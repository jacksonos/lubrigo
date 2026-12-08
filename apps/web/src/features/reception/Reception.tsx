import { useMemo, useState } from 'react';
import { useQuery } from '@powersync/react';
import {
  DEFAULT_CHECKLIST,
  FUEL_LEVELS,
  isValidDoc,
  isValidPlate,
  newTrackingToken,
  normalizePlate,
  orderCode,
  trackingHash,
  uuidv7,
  VEHICLE_TYPES,
  type ChecklistValue,
  type DocType,
  type VehicleType,
} from '@lubriflow/domain';
import { compressImage, objectKey, queueUpload } from '../../lib/attachments.ts';
import { useSellables, type Sellable } from '../../lib/catalog.ts';
import { issueMany, upsertRow, type Step } from '../../lib/commands.ts';
import { date, money, VEHICLE_TYPE_LABEL } from '../../lib/format.ts';
import { api, errorMessage } from '../../lib/http.ts';
import { navigate } from '../../lib/router.tsx';
import { sessionStore } from '../../lib/session.ts';
import { Badge, Button, Card, ErrorText, Field, Input, PageHeader, Select, cx } from '../../ui/kit.tsx';
import { SignaturePad } from '../../ui/SignaturePad.tsx';

type VehicleRow = {
  id: string;
  plate: string;
  vehicle_type: VehicleType;
  make: string | null;
  model: string | null;
  year: number | null;
  last_km: number | null;
  next_service_km: number | null;
  next_service_date: string | null;
};
type CustomerRow = {
  id: string;
  doc_type: DocType;
  doc_number: string | null;
  name: string;
  phone: string | null;
  whatsapp_consent: number;
};
type Line = Sellable & { itemId: string; qty: number };
type Damage = { id: string; note: string; blob: Blob | null };

const emptyCustomer = { id: '', docType: 'DNI' as DocType, docNumber: '', name: '', phone: '', whatsappConsent: true };

export function Reception() {
  const branchId = sessionStore.use((s) => s.branchId)!;
  const online = sessionStore.use((s) => s.online);
  const [step, setStep] = useState(1);
  const [plateInput, setPlateInput] = useState('');
  const plate = normalizePlate(plateInput);
  const { data: found } = useQuery<VehicleRow>('SELECT * FROM vehicle WHERE plate = ? LIMIT 1', [plate]);
  const existing = plate.length >= 5 ? found[0] : undefined;
  const { data: owners } = useQuery<CustomerRow>(
    'SELECT c.* FROM customer c JOIN vehicle_driver d ON d.customer_id = c.id WHERE d.vehicle_id = ? ORDER BY d.is_owner DESC',
    [existing?.id ?? ''],
  );
  const { data: history } = useQuery<{
    id: string;
    code: string;
    status: string;
    created_client_ts: string;
    km: number | null;
  }>(
    'SELECT id, code, status, created_client_ts, km FROM service_order WHERE vehicle_id = ? ORDER BY created_client_ts DESC LIMIT 5',
    [existing?.id ?? ''],
  );
  const { data: templates } = useQuery<{ items: string }>(
    'SELECT items FROM checklist_template WHERE active = 1 LIMIT 1',
  );
  const checklistItems: { key: string; label: string }[] = templates[0]
    ? JSON.parse(templates[0].items)
    : [...DEFAULT_CHECKLIST];

  const [vehicle, setVehicle] = useState({ vehicleType: 'car' as VehicleType, make: '', model: '', year: '' });
  const [customer, setCustomer] = useState(emptyCustomer);
  const [noCustomer, setNoCustomer] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [km, setKm] = useState('');
  const [fuel, setFuel] = useState<string>('1/2');
  const [checklist, setChecklist] = useState<Record<string, ChecklistValue>>({});
  const [damages, setDamages] = useState<Damage[]>([]);
  const [valuables, setValuables] = useState('');
  const [notes, setNotes] = useState('');
  const [signature, setSignature] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const vehicleType = existing?.vehicle_type ?? vehicle.vehicleType;
  const sellables = useSellables(branchId, vehicleType);
  // Prefill the customer when the plate matches a known owner (render-time adjustment).
  const ownerId = owners[0]?.id ?? '';
  const [seenOwner, setSeenOwner] = useState('');
  if (ownerId !== seenOwner) {
    setSeenOwner(ownerId);
    const o = owners[0];
    if (o)
      setCustomer({
        id: o.id,
        docType: o.doc_type,
        docNumber: o.doc_number ?? '',
        name: o.name,
        phone: o.phone ?? '',
        whatsappConsent: !!o.whatsapp_consent,
      });
  }

  const total = useMemo(() => lines.reduce((s, l) => s + Math.round((l.priceCents ?? 0) * l.qty), 0), [lines]);

  const lookup = async () => {
    setError(null);
    try {
      const r = await api<{ name: string } | null>(
        `/api/lookup/doc?type=${customer.docType}&number=${customer.docNumber}`,
      );
      if (r) setCustomer((c) => ({ ...c, name: r.name }));
      else setError('No se encontró el documento');
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const validStep1 =
    isValidPlate(plate) &&
    (noCustomer ||
      (customer.name.trim() && isValidDoc(customer.docType, customer.docType === 'NONE' ? null : customer.docNumber)));
  const validStep3 =
    km !== '' &&
    Number(km) >= 0 &&
    damages.every((d) => d.blob) &&
    (!existing?.last_km || Number(km) >= existing.last_km);

  const toggle = (s: Sellable) => {
    setLines((ls) =>
      ls.some((l) => l.refId === s.refId)
        ? ls.filter((l) => l.refId !== s.refId)
        : [...ls, { ...s, itemId: uuidv7(), qty: 1 }],
    );
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const orderId = uuidv7();
      const vehicleId = existing?.id ?? uuidv7();
      const customerId = noCustomer ? null : customer.id || uuidv7();
      const token = newTrackingToken();
      const tokenHash = await trackingHash(token);
      const damagePayload: { note: string; photoId: string }[] = [];
      const photoSteps: Step[] = [];
      for (const d of damages) {
        const key = objectKey('damage', orderId, d.id);
        await queueUpload(key, await compressImage(d.blob!));
        damagePayload.push({ note: d.note, photoId: d.id });
        photoSteps.push(photoStep(orderId, d.id, 'damage', key, d.note));
      }
      let signatureKey: string | null = null;
      if (signature) {
        const sid = uuidv7();
        signatureKey = objectKey('signature', orderId, sid, 'png');
        await queueUpload(signatureKey, signature);
        photoSteps.push(photoStep(orderId, sid, 'signature', signatureKey, null));
      }
      const steps: Step[] = [];
      if (customerId) {
        const c = {
          customerId,
          docType: customer.docType,
          docNumber: customer.docType === 'NONE' ? null : customer.docNumber,
          name: customer.name.trim(),
          phone: customer.phone || null,
          whatsappConsent: customer.whatsappConsent,
        };
        steps.push({
          type: 'UpsertCustomer',
          payload: c,
          project: async (tx, ctx) => {
            await upsertRow(tx, 'customer', customerId, {
              tenant_id: ctx.tenantId,
              doc_type: c.docType,
              doc_number: c.docNumber,
              name: c.name,
              phone: c.phone,
              whatsapp_consent: c.whatsappConsent ? 1 : 0,
              created_at: ctx.now,
            });
          },
        });
      }
      if (!existing) {
        const v = {
          vehicleId,
          plate,
          vehicleType: vehicle.vehicleType,
          make: vehicle.make || null,
          model: vehicle.model || null,
          year: vehicle.year ? Number(vehicle.year) : null,
          customerId,
        };
        steps.push({
          type: 'UpsertVehicle',
          payload: v,
          project: async (tx, ctx) => {
            await tx.execute(
              'INSERT INTO vehicle (id, tenant_id, plate, vehicle_type, make, model, year, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
              [vehicleId, ctx.tenantId, plate, v.vehicleType, v.make, v.model, v.year, ctx.now],
            );
            if (customerId)
              await tx.execute(
                'INSERT INTO vehicle_driver (id, tenant_id, vehicle_id, customer_id, is_owner) VALUES (uuid(), ?, ?, ?, 1)',
                [ctx.tenantId, vehicleId, customerId],
              );
          },
        });
      }
      const items = lines.map((l) => ({
        itemId: l.itemId,
        kind: l.kind,
        refId: l.refId,
        qty: l.qty,
        unitPriceCents: l.priceCents ?? 0,
      }));
      const stdMinutes = lines.reduce((s, l) => s + (l.kind === 'product' ? 0 : l.standardMinutes * l.qty), 0);
      steps.push({
        type: 'CreateOrder',
        payload: {
          orderId,
          vehicleId,
          customerId,
          km: Number(km),
          fuelLevel: fuel,
          checklist,
          damages: damagePayload,
          valuables: valuables || null,
          notes: notes || null,
          signatureKey,
          trackingTokenHash: tokenHash,
          items,
        },
        project: async (tx, ctx) => {
          await tx.execute(
            `INSERT INTO service_order (id, tenant_id, branch_id, code, vehicle_id, customer_id, status, status_since, km, fuel_level, checklist, damages, valuables, notes, signature_key, standard_minutes, tracking_token_hash, created_by, created_client_ts)
             VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              orderId,
              ctx.tenantId,
              ctx.branchId,
              orderCode(orderId),
              vehicleId,
              customerId,
              ctx.now,
              Number(km),
              fuel,
              JSON.stringify(checklist),
              JSON.stringify(damagePayload),
              valuables || null,
              notes || null,
              signatureKey,
              stdMinutes,
              tokenHash,
              ctx.actorId,
              ctx.now,
            ],
          );
          for (const l of lines) {
            await tx.execute(
              `INSERT INTO service_order_item (id, tenant_id, branch_id, order_id, item_kind, ref_id, description, qty, unit_price_cents, standard_minutes, is_extra, approval, created_by, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'approved', ?, ?)`,
              [
                l.itemId,
                ctx.tenantId,
                ctx.branchId,
                orderId,
                l.kind,
                l.refId,
                l.name,
                l.qty,
                l.priceCents ?? 0,
                l.standardMinutes,
                ctx.actorId,
                ctx.now,
              ],
            );
          }
          await tx.execute(
            'INSERT INTO order_status_event (id, tenant_id, branch_id, order_id, to_status, actor_id, client_ts) VALUES (uuid(), ?, ?, ?, ?, ?, ?)',
            [ctx.tenantId, ctx.branchId, orderId, 'queued', ctx.actorId, ctx.now],
          );
          await tx.execute('UPDATE vehicle SET last_km = ? WHERE id = ?', [Number(km), vehicleId]);
          await tx.execute('INSERT INTO tracking_secret (id, order_id, token) VALUES (?, ?, ?)', [
            orderId,
            orderId,
            token,
          ]);
        },
      });
      await issueMany([...steps, ...photoSteps]);
      navigate(`/orders/${orderId}?share=1`, true);
    } catch (e) {
      console.error(e);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const stepTitle = ['Vehículo y cliente', 'Servicios', 'Recepción del vehículo', 'Confirmar'][step - 1];
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Nueva orden" subtitle={`Paso ${step} de 4 · ${stepTitle}`} />
      <div className="mb-4 flex gap-1">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className={cx('h-1.5 flex-1 rounded', n <= step ? 'bg-slate-900' : 'bg-slate-200')} />
        ))}
      </div>

      {step === 1 && (
        <div className="space-y-4">
          <Card>
            <Field label="Placa">
              <Input
                autoFocus
                value={plateInput}
                onChange={(e) => setPlateInput(e.target.value)}
                placeholder="ABC-123"
                className="text-2xl font-semibold uppercase tracking-widest"
                data-testid="plate"
              />
            </Field>
            {existing && (
              <div className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm" data-testid="vehicle-found">
                <p className="font-medium">
                  {VEHICLE_TYPE_LABEL[existing.vehicle_type]} {existing.make} {existing.model} {existing.year ?? ''}
                </p>
                <p className="text-slate-600">
                  Último km: {existing.last_km ?? '—'}
                  {existing.next_service_km ? ` · Próximo mantenimiento: ${existing.next_service_km} km` : ''}
                  {existing.next_service_date ? ` / ${date(existing.next_service_date)}` : ''}
                </p>
                {history.length > 0 && (
                  <p className="mt-1 text-slate-600">Historial: {history.map((h) => h.code).join(', ')}</p>
                )}
              </div>
            )}
          </Card>
          {isValidPlate(plate) && !existing && (
            <Card title="Vehículo nuevo">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Field label="Tipo">
                  <Select
                    value={vehicle.vehicleType}
                    onChange={(e) => setVehicle({ ...vehicle, vehicleType: e.target.value as VehicleType })}
                    data-testid="vehicle-type"
                  >
                    {VEHICLE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {VEHICLE_TYPE_LABEL[t]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Marca">
                  <Input value={vehicle.make} onChange={(e) => setVehicle({ ...vehicle, make: e.target.value })} />
                </Field>
                <Field label="Modelo">
                  <Input value={vehicle.model} onChange={(e) => setVehicle({ ...vehicle, model: e.target.value })} />
                </Field>
                <Field label="Año">
                  <Input
                    inputMode="numeric"
                    value={vehicle.year}
                    onChange={(e) => setVehicle({ ...vehicle, year: e.target.value })}
                  />
                </Field>
              </div>
            </Card>
          )}
          {isValidPlate(plate) && (
            <Card
              title="Cliente"
              actions={
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={noCustomer} onChange={(e) => setNoCustomer(e.target.checked)} /> Sin
                  datos
                </label>
              }
            >
              {!noCustomer && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex gap-2">
                    <Select
                      className="w-24"
                      value={customer.docType}
                      onChange={(e) => setCustomer({ ...customer, docType: e.target.value as DocType })}
                    >
                      <option value="DNI">DNI</option>
                      <option value="RUC">RUC</option>
                      <option value="NONE">Sin doc.</option>
                    </Select>
                    {customer.docType !== 'NONE' && (
                      <Input
                        placeholder="Número"
                        inputMode="numeric"
                        value={customer.docNumber}
                        onChange={(e) => setCustomer({ ...customer, docNumber: e.target.value.trim() })}
                        data-testid="doc-number"
                      />
                    )}
                    {customer.docType !== 'NONE' && online && (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={lookup}
                        disabled={!isValidDoc(customer.docType, customer.docNumber)}
                      >
                        Buscar
                      </Button>
                    )}
                  </div>
                  <Input
                    placeholder="Nombre o razón social"
                    value={customer.name}
                    onChange={(e) => setCustomer({ ...customer, name: e.target.value })}
                    data-testid="customer-name"
                  />
                  <Input
                    placeholder="Celular (WhatsApp)"
                    inputMode="tel"
                    value={customer.phone}
                    onChange={(e) => setCustomer({ ...customer, phone: e.target.value })}
                    data-testid="customer-phone"
                  />
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={customer.whatsappConsent}
                      onChange={(e) => setCustomer({ ...customer, whatsappConsent: e.target.checked })}
                    />{' '}
                    Acepta avisos por WhatsApp
                  </label>
                </div>
              )}
            </Card>
          )}
          <ErrorText error={error} />
          <div className="flex justify-end">
            <Button size="lg" disabled={!validStep1} onClick={() => setStep(2)} data-testid="next">
              Continuar
            </Button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <Card title={`Servicios para ${VEHICLE_TYPE_LABEL[vehicleType]}`}>
            <div className="grid gap-2 sm:grid-cols-2">
              {sellables.map((s) => {
                const on = lines.some((l) => l.refId === s.refId);
                return (
                  <button
                    key={s.refId}
                    disabled={s.priceCents === null}
                    onClick={() => toggle(s)}
                    data-testid={`sellable-${s.name}`}
                    className={cx(
                      'flex items-center justify-between rounded-lg p-3 text-left ring-1 transition',
                      on ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white ring-slate-200 hover:ring-slate-400',
                      s.priceCents === null && 'opacity-40',
                    )}
                  >
                    <span>
                      <span className="block font-medium">{s.name}</span>
                      <span className={cx('text-xs', on ? 'text-slate-300' : 'text-slate-500')}>
                        {s.kind === 'combo'
                          ? 'Combo'
                          : s.kind === 'product'
                            ? `Producto · ${s.baseUnit}`
                            : s.line === 'wash'
                              ? 'Lavado'
                              : 'Lubricentro'}
                      </span>
                    </span>
                    <span className="font-semibold">{s.priceCents === null ? 'Sin precio' : money(s.priceCents)}</span>
                  </button>
                );
              })}
            </div>
          </Card>
          {lines.some((l) => l.kind === 'product') && (
            <Card title="Cantidades">
              {lines
                .filter((l) => l.kind === 'product')
                .map((l) => (
                  <div key={l.itemId} className="flex items-center justify-between gap-3 py-1 text-sm">
                    <span>{l.name}</span>
                    <Input
                      type="number"
                      step={l.fractionable ? '0.1' : '1'}
                      min="0.1"
                      className="w-28"
                      value={l.qty}
                      onChange={(e) =>
                        setLines((ls) =>
                          ls.map((x) => (x.itemId === l.itemId ? { ...x, qty: Number(e.target.value) } : x)),
                        )
                      }
                    />
                  </div>
                ))}
            </Card>
          )}
          <div className="flex items-center justify-between">
            <Button variant="secondary" onClick={() => setStep(1)}>
              Atrás
            </Button>
            <span className="text-lg font-semibold" data-testid="order-total">
              {money(total)}
            </span>
            <Button size="lg" disabled={lines.length === 0} onClick={() => setStep(3)} data-testid="next">
              Continuar
            </Button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <Card title="Datos de ingreso">
            <div className="grid grid-cols-2 gap-3">
              <Field
                label="Kilometraje"
                hint={existing?.last_km ? `Último: ${existing.last_km}` : undefined}
                error={
                  existing?.last_km && km !== '' && Number(km) < existing.last_km ? 'Menor al último registrado' : null
                }
              >
                <Input
                  inputMode="numeric"
                  value={km}
                  onChange={(e) => setKm(e.target.value.replace(/\D/g, ''))}
                  data-testid="km"
                />
              </Field>
              <Field label="Combustible">
                <div className="flex gap-1">
                  {FUEL_LEVELS.map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFuel(f)}
                      className={cx(
                        'flex-1 rounded-md py-2 text-sm ring-1',
                        fuel === f ? 'bg-slate-900 text-white ring-slate-900' : 'ring-slate-300',
                      )}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </Field>
            </div>
          </Card>
          <Card title="Checklist">
            <div className="grid gap-2 sm:grid-cols-2">
              {checklistItems.map((it) => (
                <div key={it.key} className="flex items-center justify-between gap-2 text-sm">
                  <span>{it.label}</span>
                  <div className="flex gap-1">
                    {(['ok', 'warn', 'bad'] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setChecklist({ ...checklist, [it.key]: v })}
                        className={cx(
                          'rounded px-2 py-1 text-xs ring-1',
                          checklist[it.key] === v
                            ? v === 'ok'
                              ? 'bg-emerald-600 text-white ring-emerald-600'
                              : v === 'warn'
                                ? 'bg-amber-500 text-white ring-amber-500'
                                : 'bg-red-600 text-white ring-red-600'
                            : 'ring-slate-300',
                        )}
                      >
                        {v === 'ok' ? 'Bien' : v === 'warn' ? 'Revisar' : 'Mal'}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>
          <Card
            title="Daños previos"
            actions={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setDamages((d) => [...d, { id: uuidv7(), note: '', blob: null }])}
              >
                Agregar daño
              </Button>
            }
          >
            {damages.length === 0 && <p className="text-sm text-slate-500">Sin daños registrados.</p>}
            <div className="space-y-3">
              {damages.map((d) => (
                <div key={d.id} className="flex flex-wrap items-center gap-2">
                  <Input
                    className="flex-1"
                    placeholder="Ej.: rayón puerta trasera izquierda"
                    value={d.note}
                    onChange={(e) =>
                      setDamages((ds) => ds.map((x) => (x.id === d.id ? { ...x, note: e.target.value } : x)))
                    }
                  />
                  <label
                    className={cx(
                      'cursor-pointer rounded-lg px-3 py-2 text-sm ring-1',
                      d.blob ? 'bg-emerald-50 text-emerald-700 ring-emerald-300' : 'ring-red-300 text-red-700',
                    )}
                  >
                    {d.blob ? 'Foto lista' : 'Tomar foto'}
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) setDamages((ds) => ds.map((x) => (x.id === d.id ? { ...x, blob: file } : x)));
                      }}
                    />
                  </label>
                  <Button size="sm" variant="ghost" onClick={() => setDamages((ds) => ds.filter((x) => x.id !== d.id))}>
                    Quitar
                  </Button>
                </div>
              ))}
            </div>
          </Card>
          <Card title="Objetos de valor y notas">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                placeholder="Objetos de valor declarados"
                value={valuables}
                onChange={(e) => setValuables(e.target.value)}
              />
              <Input placeholder="Notas para el equipo" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </Card>
          <Card title="Firma del cliente">
            <SignaturePad onChange={setSignature} />
          </Card>
          <div className="flex justify-between">
            <Button variant="secondary" onClick={() => setStep(2)}>
              Atrás
            </Button>
            <Button size="lg" disabled={!validStep3} onClick={() => setStep(4)} data-testid="next">
              Continuar
            </Button>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-4">
          <Card title="Resumen">
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <dt className="text-slate-500">Placa</dt>
              <dd className="font-semibold">{plate}</dd>
              <dt className="text-slate-500">Cliente</dt>
              <dd>{noCustomer ? '—' : customer.name}</dd>
              <dt className="text-slate-500">Kilometraje</dt>
              <dd>{km}</dd>
              <dt className="text-slate-500">Daños</dt>
              <dd>{damages.length}</dd>
            </dl>
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {lines.map((l) => (
                <li key={l.itemId} className="flex justify-between py-1.5">
                  <span>
                    {l.name}
                    {l.qty !== 1 ? ` × ${l.qty}` : ''}
                  </span>
                  <span>{money(Math.round((l.priceCents ?? 0) * l.qty))}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-right text-lg font-semibold">{money(total)}</p>
            {!online && <Badge tone="amber">Sin conexión: la orden se sincroniza al volver la red</Badge>}
          </Card>
          <ErrorText error={error} />
          <div className="flex justify-between">
            <Button variant="secondary" onClick={() => setStep(3)}>
              Atrás
            </Button>
            <Button size="lg" onClick={submit} disabled={busy} data-testid="create-order">
              {busy ? 'Creando…' : 'Crear orden'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function photoStep(orderId: string, photoId: string, kind: string, key: string, note: string | null): Step {
  return {
    type: 'AddOrderPhoto',
    payload: { photoId, orderId, kind, objectKey: key, note },
    project: async (tx, ctx) => {
      await tx.execute(
        'INSERT INTO order_photo (id, tenant_id, branch_id, order_id, kind, object_key, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [photoId, ctx.tenantId, ctx.branchId, orderId, kind, key, note, ctx.actorId, ctx.now],
      );
    },
  };
}
