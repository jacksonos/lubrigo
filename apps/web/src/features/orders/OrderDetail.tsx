import { useEffect, useState } from 'react';
import { useQuery } from '@powersync/react';
import { can, isOpen, nextStatuses, STATUS_LABEL, type OrderStatus } from '@lubriflow/domain';
import { photoUrl } from '../../lib/attachments.ts';
import { recipeFor, useSellables, type Sellable } from '../../lib/catalog.ts';
import { dateTime, duration, minutesSince, money, VEHICLE_TYPE_LABEL, whatsappLink } from '../../lib/format.ts';
import { errorMessage } from '../../lib/http.ts';
import { Link } from '../../lib/router.tsx';
import { currentActor, currentRole, sessionStore } from '../../lib/session.ts';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorText,
  Field,
  Input,
  Modal,
  Select,
  useAction,
  type Tone,
} from '../../ui/kit.tsx';
import * as A from './actions.ts';
import { ORDER_EXTRA_ACTIONS } from './extensions.tsx';

type Order = {
  id: string;
  code: string;
  status: OrderStatus;
  status_since: string;
  km: number | null;
  fuel_level: string | null;
  checklist: string;
  damages: string;
  valuables: string | null;
  notes: string | null;
  bay_id: string | null;
  standard_minutes: number;
  created_client_ts: string;
  customer_id: string | null;
  vehicle_id: string;
  cancel_reason: string | null;
  plate: string;
  vehicle_type: string;
  make: string | null;
  model: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  whatsapp_consent: number | null;
};
type Item = {
  id: string;
  item_kind: string;
  ref_id: string;
  description: string;
  qty: number;
  unit_price_cents: number;
  is_extra: number;
  approval: string;
  approval_channel: string | null;
};
type Consumption = {
  id: string;
  order_item_id: string;
  product_id: string;
  qty_base: number;
  name: string;
  base_unit: string;
};

export const STATUS_TONE: Record<OrderStatus, Tone> = {
  received: 'slate',
  queued: 'slate',
  in_progress: 'blue',
  quality_check: 'violet',
  ready: 'green',
  delivered: 'green',
  cancelled: 'red',
};

export function OrderDetail({ params }: { params: Record<string, string> }) {
  const id = params.id!;
  const branchId = sessionStore.use((s) => s.branchId);
  const role = currentRole();
  const { data: orders } = useQuery<Order>(
    `SELECT o.*, v.plate, v.vehicle_type, v.make, v.model, c.name AS customer_name, c.phone AS customer_phone, c.whatsapp_consent
     FROM service_order o JOIN vehicle v ON v.id = o.vehicle_id LEFT JOIN customer c ON c.id = o.customer_id WHERE o.id = ?`,
    [id],
  );
  const o = orders[0];
  const { data: items } = useQuery<Item>('SELECT * FROM service_order_item WHERE order_id = ? ORDER BY created_at', [
    id,
  ]);
  const { data: assigned } = useQuery<{ collaborator_id: string; full_name: string }>(
    'SELECT a.collaborator_id, c.full_name FROM order_assignment a JOIN collaborator c ON c.id = a.collaborator_id WHERE a.order_id = ?',
    [id],
  );
  const { data: events } = useQuery<{
    id: string;
    from_status: string | null;
    to_status: OrderStatus;
    reason: string | null;
    client_ts: string;
  }>('SELECT * FROM order_status_event WHERE order_id = ? ORDER BY client_ts', [id]);
  const { data: photos } = useQuery<{ id: string; kind: string; object_key: string; note: string | null }>(
    'SELECT * FROM order_photo WHERE order_id = ? ORDER BY created_at',
    [id],
  );
  const { data: consumption } = useQuery<Consumption>(
    'SELECT ic.*, p.name, p.base_unit FROM item_consumption ic JOIN product p ON p.id = ic.product_id WHERE ic.order_id = ?',
    [id],
  );
  const { data: secrets } = useQuery<{ token: string }>('SELECT token FROM tracking_secret WHERE order_id = ?', [id]);
  const [share, setShare] = useState(() => new URLSearchParams(location.search).has('share'));
  const [reasonFor, setReasonFor] = useState<OrderStatus | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const act = useAction(async (fn: () => Promise<unknown>) => fn(), errorMessage);

  if (!o) return <Empty>Orden no encontrada en este dispositivo.</Empty>;
  const open = isOpen(o.status);
  const billable = items.filter((i) => i.approval === 'approved');
  const total = billable.reduce((s, i) => s + Math.round(i.unit_price_cents * i.qty), 0);
  const pendingExtras = items.filter((i) => i.approval === 'pending');
  const token = secrets[0]?.token;
  const actor = currentActor();
  const nexts = nextStatuses(o.status).filter(
    (s) => s !== 'delivered' && (s !== 'cancelled' || (role && can(role, 'orders.cancel'))),
  );

  const move = (to: OrderStatus) => {
    if (to === 'cancelled' || (o.status === 'quality_check' && to === 'in_progress')) setReasonFor(to);
    else void act.run(() => A.changeStatus(o.id, o.status, to));
  };

  const shareText = (t: string) =>
    `Hola${o.customer_name ? ` ${o.customer_name.split(' ')[0]}` : ''}, sigue la atención de tu vehículo ${o.plate} aquí: ${A.trackingUrl(t)}`;
  const readyText = (t?: string) =>
    `Hola${o.customer_name ? ` ${o.customer_name.split(' ')[0]}` : ''}, tu vehículo ${o.plate} está listo para recoger.${t ? ` Detalle: ${A.trackingUrl(t)}` : ''}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-wider" data-testid="order-plate">
              {o.plate}
            </h1>
            <Badge tone={STATUS_TONE[o.status]} data-testid="order-status">
              {STATUS_LABEL[o.status]}
            </Badge>
          </div>
          <p className="text-sm text-slate-500">
            {o.code} · {VEHICLE_TYPE_LABEL[o.vehicle_type]} {o.make} {o.model} ·{' '}
            {duration(minutesSince(o.status_since))} en este estado
          </p>
          {o.customer_name && (
            <p className="text-sm">
              {o.customer_name}
              {o.customer_phone ? ` · ${o.customer_phone}` : ''}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setShare(true)} data-testid="share">
            Link de seguimiento
          </Button>
          {o.status === 'ready' && o.customer_phone && (
            <a
              className="inline-flex items-center rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white"
              href={whatsappLink(o.customer_phone, readyText(token))}
              target="_blank"
              rel="noreferrer"
              data-testid="notify-ready"
            >
              Avisar por WhatsApp
            </a>
          )}
          {ORDER_EXTRA_ACTIONS.map((X, i) => (
            <X key={i} order={{ id: o.id, status: o.status, total }} />
          ))}
        </div>
      </div>

      {open && (
        <Card>
          <div className="flex flex-wrap gap-2" data-testid="status-actions">
            {nexts.map((s) => (
              <Button
                key={s}
                variant={s === 'cancelled' ? 'danger' : 'primary'}
                onClick={() => move(s)}
                disabled={act.busy}
                data-testid={`to-${s}`}
              >
                {s === 'cancelled'
                  ? 'Cancelar orden'
                  : o.status === 'quality_check' && s === 'in_progress'
                    ? 'Devolver a proceso'
                    : `Pasar a ${STATUS_LABEL[s]}`}
              </Button>
            ))}
          </div>
          {pendingExtras.length > 0 && o.status === 'quality_check' && (
            <p className="mt-2 text-sm text-amber-700">Hay adicionales sin decidir: no se puede marcar como listo.</p>
          )}
          <ErrorText error={act.error} />
        </Card>
      )}
      {o.status === 'cancelled' && o.cancel_reason && (
        <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">Cancelada: {o.cancel_reason}</p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card
            title="Servicios y productos"
            actions={
              open && (
                <Button size="sm" variant="secondary" onClick={() => setAddOpen(true)} data-testid="add-item">
                  {o.status === 'queued' || o.status === 'received' ? 'Agregar' : 'Proponer adicional'}
                </Button>
              )
            }
          >
            <ul className="divide-y divide-slate-100 text-sm">
              {items.map((i) => (
                <li
                  key={i.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                  data-testid={`item-${i.description}`}
                >
                  <div>
                    <span className={i.approval === 'rejected' ? 'text-slate-400 line-through' : ''}>
                      {i.description}
                      {i.qty !== 1 ? ` × ${i.qty}` : ''}
                    </span>
                    {i.is_extra ? (
                      <Badge tone={i.approval === 'pending' ? 'amber' : i.approval === 'approved' ? 'green' : 'red'}>
                        adicional{' '}
                        {i.approval === 'pending'
                          ? 'por aprobar'
                          : i.approval === 'approved'
                            ? `aprobado (${i.approval_channel})`
                            : 'rechazado'}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <span>{money(Math.round(i.unit_price_cents * i.qty))}</span>
                    {i.approval === 'pending' && role && can(role, 'orders.approveExtra') && (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => act.run(() => A.decideExtra(o.id, i.id, 'approved', 'presencial'))}
                          data-testid={`approve-${i.description}`}
                        >
                          Aprobó
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => act.run(() => A.decideExtra(o.id, i.id, 'rejected', 'presencial'))}
                        >
                          No aprobó
                        </Button>
                      </>
                    )}
                    {open &&
                      (o.status === 'queued' || o.status === 'received') &&
                      role &&
                      can(role, 'orders.create') && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => act.run(() => A.removeItem(o.id, i.id))}
                          aria-label="Quitar"
                        >
                          ✕
                        </Button>
                      )}
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-right font-semibold" data-testid="detail-total">
              Total: {money(total)}
            </p>
          </Card>

          {open && <ConsumptionCard orderId={o.id} items={items} consumption={consumption} />}

          <Card
            title="Fotos"
            actions={open && <PhotoButton orderId={o.id} kind={o.status === 'quality_check' ? 'qc' : 'work'} />}
          >
            {photos.length === 0 ? (
              <p className="text-sm text-slate-500">Sin fotos.</p>
            ) : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {photos.map((p) => (
                  <Photo key={p.id} objectKey={p.object_key} label={p.note ?? p.kind} />
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          {open && (
            <AssignCard
              orderId={o.id}
              branchId={branchId!}
              bayId={o.bay_id}
              assigned={assigned.map((a) => a.collaborator_id)}
              actorId={actor?.id}
              actorKind={actor?.kind}
            />
          )}
          <Card title="Recepción">
            <dl className="grid grid-cols-2 gap-1 text-sm">
              <dt className="text-slate-500">Km</dt>
              <dd>{o.km ?? '—'}</dd>
              <dt className="text-slate-500">Combustible</dt>
              <dd>{o.fuel_level ?? '—'}</dd>
              <dt className="text-slate-500">Objetos</dt>
              <dd>{o.valuables ?? '—'}</dd>
              <dt className="text-slate-500">Ingreso</dt>
              <dd>{dateTime(o.created_client_ts)}</dd>
            </dl>
            <ChecklistView raw={o.checklist} />
          </Card>
          <NotesCard orderId={o.id} notes={o.notes ?? ''} editable={open} />
          <Card title="Historial">
            <ol className="space-y-1 text-sm">
              {events.map((e) => (
                <li key={e.id}>
                  <span className="text-slate-500">{dateTime(e.client_ts)}</span> · {STATUS_LABEL[e.to_status]}
                  {e.reason ? ` — ${e.reason}` : ''}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <Modal open={share} onClose={() => setShare(false)} title="Seguimiento para el cliente">
        {token ? (
          <div className="space-y-3">
            <Input
              readOnly
              value={A.trackingUrl(token)}
              data-testid="tracking-url"
              onFocus={(e) => e.target.select()}
            />
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => navigator.clipboard?.writeText(A.trackingUrl(token))}>
                Copiar
              </Button>
              {o.customer_phone && (
                <a
                  className="inline-flex items-center rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white"
                  href={whatsappLink(o.customer_phone, shareText(token))}
                  target="_blank"
                  rel="noreferrer"
                >
                  Enviar por WhatsApp
                </a>
              )}
            </div>
            {o.customer_phone && !o.whatsapp_consent && (
              <p className="text-xs text-amber-700">El cliente no aceptó avisos por WhatsApp (RN-043).</p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              El link se creó en otro dispositivo. Genera uno nuevo; el anterior deja de funcionar.
            </p>
            <Button onClick={() => act.run(() => A.regenerateToken(o.id))}>Generar link nuevo</Button>
          </div>
        )}
      </Modal>
      <ReasonModal
        to={reasonFor}
        onClose={() => setReasonFor(null)}
        onSubmit={(r) => {
          void act.run(() => A.changeStatus(o.id, o.status, reasonFor!, r));
          setReasonFor(null);
        }}
      />
      <AddItemModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        orderId={o.id}
        vehicleType={o.vehicle_type}
        branchId={branchId!}
        extra={!['queued', 'received'].includes(o.status)}
      />
    </div>
  );
}

function ChecklistView({ raw }: { raw: string }) {
  const entries = Object.entries(JSON.parse(raw || '{}') as Record<string, string>).filter(([, v]) => v !== 'ok');
  if (!entries.length) return null;
  return (
    <p className="mt-2 text-xs text-amber-700">
      Observado: {entries.map(([k, v]) => `${k} (${v === 'bad' ? 'mal' : 'revisar'})`).join(', ')}
    </p>
  );
}

function ReasonModal({
  to,
  onClose,
  onSubmit,
}: {
  to: OrderStatus | null;
  onClose: () => void;
  onSubmit: (r: string) => void;
}) {
  const [r, setR] = useState('');
  return (
    <Modal
      open={!!to}
      onClose={onClose}
      title={to === 'cancelled' ? 'Motivo de cancelación' : 'Observaciones de calidad'}
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(r);
          setR('');
        }}
      >
        <Input autoFocus value={r} onChange={(e) => setR(e.target.value)} required data-testid="reason" />
        <Button type="submit" className="w-full" data-testid="reason-ok">
          Confirmar
        </Button>
      </form>
    </Modal>
  );
}

function AddItemModal({
  open,
  onClose,
  orderId,
  vehicleType,
  branchId,
  extra,
}: {
  open: boolean;
  onClose: () => void;
  orderId: string;
  vehicleType: string;
  branchId: string;
  extra: boolean;
}) {
  const list = useSellables(branchId, vehicleType);
  const [qty, setQty] = useState(1);
  const a = useAction(async (s: Sellable) => {
    await A.addItem(orderId, s, qty, extra);
    onClose();
  }, errorMessage);
  return (
    <Modal open={open} onClose={onClose} title={extra ? 'Proponer adicional' : 'Agregar a la orden'}>
      {extra && <p className="mb-3 text-sm text-slate-600">El cliente lo aprobará desde su link o en persona.</p>}
      <Field label="Cantidad">
        <Input type="number" min="0.1" step="0.1" value={qty} onChange={(e) => setQty(Number(e.target.value))} />
      </Field>
      <div className="mt-3 max-h-80 space-y-1 overflow-y-auto">
        {list
          .filter((s) => s.priceCents !== null)
          .map((s) => (
            <button
              key={s.refId}
              onClick={() => a.run(s)}
              className="flex w-full justify-between rounded-lg p-2 text-left text-sm hover:bg-slate-100"
              data-testid={`add-${s.name}`}
            >
              <span>{s.name}</span>
              <span>{money(s.priceCents)}</span>
            </button>
          ))}
      </div>
      <ErrorText error={a.error} />
    </Modal>
  );
}

function AssignCard({
  orderId,
  branchId,
  bayId,
  assigned,
  actorId,
  actorKind,
}: {
  orderId: string;
  branchId: string;
  bayId: string | null;
  assigned: string[];
  actorId?: string;
  actorKind?: string;
}) {
  const { data: bays } = useQuery<{ id: string; name: string }>(
    'SELECT id, name FROM bay WHERE branch_id = ? AND active = 1 ORDER BY name',
    [branchId],
  );
  const { data: cols } = useQuery<{ id: string; full_name: string }>(
    "SELECT id, full_name FROM collaborator WHERE branch_id = ? AND active = 1 AND role = 'OPR' ORDER BY full_name",
    [branchId],
  );
  const [bay, setBay] = useState(bayId ?? '');
  const [sel, setSel] = useState<string[]>(assigned);
  // Reset local edits when synced data changes (render-time adjustment, no effect).
  const sourceKey = `${bayId ?? ''}|${assigned.join()}`;
  const [seenKey, setSeenKey] = useState(sourceKey);
  if (seenKey !== sourceKey) {
    setSeenKey(sourceKey);
    setBay(bayId ?? '');
    setSel(assigned);
  }
  const role = currentRole();
  const a = useAction(() => A.assign(orderId, bay || null, sel), errorMessage);
  const isOperator = actorKind === 'collaborator' || role === 'OPR';
  return (
    <Card title="Asignación">
      <div className="space-y-3">
        <Field label="Bahía">
          <Select value={bay} onChange={(e) => setBay(e.target.value)} data-testid="assign-bay">
            <option value="">—</option>
            {bays.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex flex-wrap gap-2">
          {cols.map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={isOperator && c.id !== actorId}
              onClick={() => setSel((s) => (s.includes(c.id) ? s.filter((x) => x !== c.id) : [...s, c.id]))}
              data-testid={`assign-${c.full_name}`}
              className={`rounded-full px-3 py-1 text-sm ring-1 ${sel.includes(c.id) ? 'bg-slate-900 text-white ring-slate-900' : 'ring-slate-300'} disabled:opacity-40`}
            >
              {c.full_name}
            </button>
          ))}
          {cols.length === 0 && <span className="text-sm text-slate-500">Sin operarios en la sucursal.</span>}
        </div>
        <Button
          className="w-full"
          variant="secondary"
          onClick={() => a.run()}
          disabled={a.busy}
          data-testid="assign-save"
        >
          Guardar asignación
        </Button>
        <ErrorText error={a.error} />
      </div>
    </Card>
  );
}

function ConsumptionCard({
  orderId,
  items,
  consumption,
}: {
  orderId: string;
  items: Item[];
  consumption: Consumption[];
}) {
  const [recipes, setRecipes] = useState<Record<string, Awaited<ReturnType<typeof recipeFor>>>>({});
  const services = items.filter((i) => i.item_kind === 'service' && i.approval !== 'rejected');
  useEffect(() => {
    void Promise.all(services.map(async (s) => [s.id, await recipeFor(s.ref_id)] as const)).then((e) =>
      setRecipes(Object.fromEntries(e)),
    );
  }, [services.map((s) => s.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const a = useAction(async (fn: () => Promise<unknown>) => fn(), errorMessage);
  if (!services.some((s) => (recipes[s.id] ?? []).length)) return null;
  return (
    <Card title="Consumo de insumos">
      {services.map((s) => (
        <div key={s.id} className="mb-2 text-sm">
          <p className="font-medium">{s.description}</p>
          {(recipes[s.id] ?? []).map((r) => {
            const rec = consumption.find((c) => c.order_item_id === s.id && c.product_id === r.product_id);
            return (
              <ConsumptionRow
                key={r.product_id}
                label={`${r.name}`}
                unit={r.base_unit}
                suggested={r.qty_base * s.qty}
                recorded={rec?.qty_base}
                onSave={(q) => a.run(() => A.recordConsumption(orderId, s.id, r.product_id, q, rec?.id))}
              />
            );
          })}
        </div>
      ))}
      <ErrorText error={a.error} />
    </Card>
  );
}

function ConsumptionRow({
  label,
  unit,
  suggested,
  recorded,
  onSave,
}: {
  label: string;
  unit: string;
  suggested: number;
  recorded?: number;
  onSave: (q: number) => void;
}) {
  const [q, setQ] = useState(String(recorded ?? suggested));
  return (
    <div className="flex items-center justify-between gap-2 py-1">
      <span>
        {label}{' '}
        <span className="text-xs text-slate-500">
          (receta {suggested} {unit})
        </span>
      </span>
      <div className="flex items-center gap-2">
        <Input className="w-24 py-1" type="number" step="0.1" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button
          size="sm"
          variant={recorded !== undefined ? 'secondary' : 'primary'}
          onClick={() => onSave(Number(q))}
          data-testid={`consume-${label}`}
        >
          {recorded !== undefined ? 'Actualizar' : 'Registrar'}
        </Button>
      </div>
    </div>
  );
}

function PhotoButton({ orderId, kind }: { orderId: string; kind: 'work' | 'qc' }) {
  const a = useAction((f: File) => A.addPhoto(orderId, kind, f, null), errorMessage);
  return (
    <label className="cursor-pointer rounded-lg px-3 py-1.5 text-sm ring-1 ring-slate-300 hover:bg-slate-50">
      {a.busy ? 'Guardando…' : 'Agregar foto'}
      <input
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void a.run(f);
        }}
      />
    </label>
  );
}

function Photo({ objectKey, label }: { objectKey: string; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    void photoUrl(objectKey).then(setUrl);
  }, [objectKey]);
  return (
    <figure className="overflow-hidden rounded-lg bg-slate-100">
      {url ? (
        <img src={url} alt={label} className="aspect-square w-full object-cover" />
      ) : (
        <div className="flex aspect-square items-center justify-center text-xs text-slate-400">sin conexión</div>
      )}
      <figcaption className="truncate px-1 py-0.5 text-xs text-slate-600">{label}</figcaption>
    </figure>
  );
}

function NotesCard({ orderId, notes, editable }: { orderId: string; notes: string; editable: boolean }) {
  const [v, setV] = useState(notes);
  const [seen, setSeen] = useState(notes);
  if (seen !== notes) {
    setSeen(notes);
    setV(notes);
  }
  const a = useAction(() => A.updateNotes(orderId, v), errorMessage);
  return (
    <Card title="Notas">
      {editable ? (
        <div className="space-y-2">
          <textarea
            className="w-full rounded-lg border border-slate-300 p-2 text-sm"
            rows={3}
            value={v}
            onChange={(e) => setV(e.target.value)}
          />
          {v !== notes && (
            <Button size="sm" onClick={() => a.run()}>
              Guardar
            </Button>
          )}
        </div>
      ) : (
        <p className="text-sm">{notes || '—'}</p>
      )}
    </Card>
  );
}

export function OrdersList() {
  const branchId = sessionStore.use((s) => s.branchId);
  const [q, setQ] = useState('');
  const { data } = useQuery<{
    id: string;
    code: string;
    status: OrderStatus;
    plate: string;
    created_client_ts: string;
    customer: string | null;
  }>(
    `SELECT o.id, o.code, o.status, v.plate, o.created_client_ts, c.name AS customer FROM service_order o JOIN vehicle v ON v.id = o.vehicle_id
     LEFT JOIN customer c ON c.id = o.customer_id WHERE o.branch_id = ? AND (v.plate LIKE ? OR o.code LIKE ? OR c.name LIKE ?) ORDER BY o.created_client_ts DESC LIMIT 100`,
    [branchId ?? '', `%${q.toUpperCase()}%`, `%${q.toUpperCase()}%`, `%${q}%`],
  );
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Órdenes</h1>
        <Input
          className="max-w-xs"
          placeholder="Buscar placa, código o cliente"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <Card>
        {data.length === 0 ? (
          <Empty>Sin órdenes.</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.map((o) => (
              <li key={o.id}>
                <Link
                  to={`/orders/${o.id}`}
                  className="flex items-center justify-between gap-2 py-2 text-sm hover:bg-slate-50"
                >
                  <span>
                    <span className="font-semibold tracking-wider">{o.plate}</span>{' '}
                    <span className="text-slate-500">{o.code}</span> {o.customer}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">{dateTime(o.created_client_ts)}</span>
                    <Badge tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Badge>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
