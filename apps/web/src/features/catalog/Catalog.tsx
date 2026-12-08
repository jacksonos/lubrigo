import { useState } from 'react';
import { useQuery } from '@powersync/react';
import { toCents, VEHICLE_TYPES, type VehicleType } from '@lubriflow/domain';
import { money, VEHICLE_TYPE_LABEL } from '../../lib/format.ts';
import { api, errorMessage } from '../../lib/http.ts';
import { sessionStore } from '../../lib/session.ts';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorText,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Table,
  cx,
  useAction,
} from '../../ui/kit.tsx';

type Svc = {
  id: string;
  name: string;
  line: string;
  standard_minutes: number;
  interval_km: number | null;
  interval_days: number | null;
  active: number;
};
type Prod = {
  id: string;
  name: string;
  brand: string | null;
  category: string;
  base_unit: string;
  fractionable: number;
  viscosity: string | null;
  active: number;
  price_cents: number | null;
};

export function Catalog() {
  const [tab, setTab] = useState<'services' | 'products' | 'combos'>('services');
  return (
    <div>
      <PageHeader title="Catálogo" subtitle="Precios por sucursal y tipo de vehículo. Requiere conexión para editar." />
      <div className="mb-4 flex gap-1">
        {(['services', 'products', 'combos'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cx(
              'rounded-lg px-3 py-1.5 text-sm',
              tab === t ? 'bg-slate-900 text-white' : 'bg-white ring-1 ring-slate-200',
            )}
          >
            {t === 'services' ? 'Servicios' : t === 'products' ? 'Productos' : 'Combos'}
          </button>
        ))}
      </div>
      {tab === 'services' && <Services />}
      {tab === 'products' && <Products />}
      {tab === 'combos' && <Combos />}
    </div>
  );
}

function Services() {
  const branchId = sessionStore.use((s) => s.branchId)!;
  const { data } = useQuery<Svc>('SELECT * FROM service ORDER BY line, name');
  const { data: prices } = useQuery<{ service_id: string; vehicle_type: string; price_cents: number }>(
    'SELECT service_id, vehicle_type, price_cents FROM service_price WHERE branch_id = ?',
    [branchId],
  );
  const [edit, setEdit] = useState<Partial<Svc> | null>(null);
  const [recipe, setRecipe] = useState<Svc | null>(null);
  return (
    <Card
      actions={
        <Button onClick={() => setEdit({ line: 'lube', standard_minutes: 30, active: 1 })} data-testid="new-service">
          Nuevo servicio
        </Button>
      }
    >
      {data.length === 0 ? (
        <Empty>Sin servicios.</Empty>
      ) : (
        <Table head={['Servicio', 'Línea', ...VEHICLE_TYPES.map((t) => VEHICLE_TYPE_LABEL[t]!), '']}>
          {data.map((s) => (
            <tr key={s.id} className={s.active ? '' : 'opacity-50'}>
              <td className="px-2 py-2">
                {s.name}
                <span className="block text-xs text-slate-500">
                  {s.standard_minutes} min{s.interval_km ? ` · cada ${s.interval_km} km` : ''}
                </span>
              </td>
              <td className="px-2 py-2">
                <Badge tone={s.line === 'wash' ? 'blue' : 'amber'}>
                  {s.line === 'wash' ? 'Lavado' : 'Lubricentro'}
                </Badge>
              </td>
              {VEHICLE_TYPES.map((t) => {
                const p = prices.find((x) => x.service_id === s.id && x.vehicle_type === t);
                return (
                  <td key={t} className="px-2 py-2">
                    {p ? money(p.price_cents) : <span className="text-slate-400">—</span>}
                  </td>
                );
              })}
              <td className="whitespace-nowrap px-2 py-2 text-right">
                <Button size="sm" variant="ghost" onClick={() => setEdit(s)}>
                  Editar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setRecipe(s)}>
                  Receta
                </Button>
              </td>
            </tr>
          ))}
        </Table>
      )}
      <ServiceModal svc={edit} onClose={() => setEdit(null)} prices={prices} />
      <RecipeModal svc={recipe} onClose={() => setRecipe(null)} />
    </Card>
  );
}

function ServiceModal({
  svc,
  onClose,
  prices,
}: {
  svc: Partial<Svc> | null;
  onClose: () => void;
  prices: { service_id: string; vehicle_type: string; price_cents: number }[];
}) {
  const branchId = sessionStore.use((s) => s.branchId)!;
  const [f, setF] = useState<Partial<Svc>>({});
  const [pr, setPr] = useState<Record<string, string>>({});
  const [last, setLast] = useState<Partial<Svc> | null>(null);
  if (svc !== last) {
    setLast(svc);
    setF(svc ?? {});
    setPr(
      Object.fromEntries(
        VEHICLE_TYPES.map((t) => {
          const p = prices.find((x) => x.service_id === svc?.id && x.vehicle_type === t);
          return [t, p ? (p.price_cents / 100).toFixed(2) : ''];
        }),
      ),
    );
  }
  const a = useAction(async () => {
    const { id } = await api<{ id: string }>('/api/catalog/services', {
      body: {
        id: f.id,
        name: f.name,
        line: f.line,
        standardMinutes: Number(f.standard_minutes ?? 0),
        intervalKm: f.interval_km ? Number(f.interval_km) : null,
        intervalDays: f.interval_days ? Number(f.interval_days) : null,
        active: f.active !== 0,
      },
      branch: false,
    });
    const list = Object.entries(pr)
      .filter(([, v]) => v !== '')
      .map(([vehicleType, v]) => ({ vehicleType: vehicleType as VehicleType, priceCents: toCents(v) }));
    if (list.length)
      await api(`/api/catalog/services/${id}/prices`, {
        method: 'PUT',
        body: { branchId, prices: list },
        branch: false,
      });
    onClose();
  }, errorMessage);
  return (
    <Modal open={!!svc} onClose={onClose} title={f.id ? 'Editar servicio' : 'Nuevo servicio'}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run();
        }}
      >
        <Field label="Nombre">
          <Input
            value={f.name ?? ''}
            onChange={(e) => setF({ ...f, name: e.target.value })}
            required
            data-testid="svc-name"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Línea">
            <Select value={f.line} onChange={(e) => setF({ ...f, line: e.target.value })}>
              <option value="lube">Lubricentro</option>
              <option value="wash">Lavado</option>
            </Select>
          </Field>
          <Field label="Minutos estándar">
            <Input
              type="number"
              value={f.standard_minutes ?? ''}
              onChange={(e) => setF({ ...f, standard_minutes: Number(e.target.value) })}
            />
          </Field>
          <Field label="Repetir cada (km)">
            <Input
              type="number"
              value={f.interval_km ?? ''}
              onChange={(e) => setF({ ...f, interval_km: e.target.value ? Number(e.target.value) : null })}
            />
          </Field>
          <Field label="Repetir cada (días)">
            <Input
              type="number"
              value={f.interval_days ?? ''}
              onChange={(e) => setF({ ...f, interval_days: e.target.value ? Number(e.target.value) : null })}
            />
          </Field>
        </div>
        <p className="text-sm font-medium">Precios en esta sucursal (con IGV)</p>
        <div className="grid grid-cols-2 gap-3">
          {VEHICLE_TYPES.map((t) => (
            <Field key={t} label={VEHICLE_TYPE_LABEL[t]!}>
              <Input
                inputMode="decimal"
                placeholder="—"
                value={pr[t] ?? ''}
                onChange={(e) => setPr({ ...pr, [t]: e.target.value })}
                data-testid={`price-${t}`}
              />
            </Field>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.active !== 0}
            onChange={(e) => setF({ ...f, active: e.target.checked ? 1 : 0 })}
          />{' '}
          Activo
        </label>
        <ErrorText error={a.error} />
        <Button type="submit" className="w-full" disabled={a.busy} data-testid="svc-save">
          Guardar
        </Button>
      </form>
    </Modal>
  );
}

function RecipeModal({ svc, onClose }: { svc: Svc | null; onClose: () => void }) {
  const { data: products } = useQuery<{ id: string; name: string; base_unit: string }>(
    'SELECT id, name, base_unit FROM product WHERE active = 1 ORDER BY name',
  );
  const { data: current } = useQuery<{ product_id: string; qty_base: number }>(
    'SELECT product_id, qty_base FROM service_recipe WHERE service_id = ?',
    [svc?.id ?? ''],
  );
  const [rows, setRows] = useState<{ productId: string; qtyBase: string }[] | null>(null);
  const list = rows ?? current.map((c) => ({ productId: c.product_id, qtyBase: String(c.qty_base) }));
  const a = useAction(async () => {
    await api(`/api/catalog/services/${svc!.id}/recipe`, {
      method: 'PUT',
      body: {
        items: list
          .filter((r) => r.productId && Number(r.qtyBase) > 0)
          .map((r) => ({ productId: r.productId, qtyBase: Number(r.qtyBase) })),
      },
      branch: false,
    });
    setRows(null);
    onClose();
  }, errorMessage);
  return (
    <Modal
      open={!!svc}
      onClose={() => {
        setRows(null);
        onClose();
      }}
      title={`Receta: ${svc?.name ?? ''}`}
    >
      <div className="space-y-2">
        {list.map((r, i) => (
          <div key={i} className="flex gap-2">
            <Select
              value={r.productId}
              onChange={(e) => setRows(list.map((x, j) => (j === i ? { ...x, productId: e.target.value } : x)))}
            >
              <option value="">Producto…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.base_unit})
                </option>
              ))}
            </Select>
            <Input
              className="w-24"
              type="number"
              step="0.1"
              value={r.qtyBase}
              onChange={(e) => setRows(list.map((x, j) => (j === i ? { ...x, qtyBase: e.target.value } : x)))}
            />
          </div>
        ))}
        <Button variant="ghost" size="sm" onClick={() => setRows([...list, { productId: '', qtyBase: '1' }])}>
          Agregar insumo
        </Button>
        <ErrorText error={a.error} />
        <Button className="w-full" onClick={() => a.run()} disabled={a.busy}>
          Guardar receta
        </Button>
      </div>
    </Modal>
  );
}

function Products() {
  const branchId = sessionStore.use((s) => s.branchId)!;
  const { data } = useQuery<Prod>(
    'SELECT p.*, pp.price_cents FROM product p LEFT JOIN product_price pp ON pp.product_id = p.id AND pp.branch_id = ? ORDER BY p.category, p.name',
    [branchId],
  );
  const [edit, setEdit] = useState<(Partial<Prod> & { price?: string }) | null>(null);
  const a = useAction(async () => {
    const f = edit!;
    const { id } = await api<{ id: string }>('/api/catalog/products', {
      body: {
        id: f.id,
        name: f.name,
        brand: f.brand || null,
        category: f.category ?? 'oil',
        baseUnit: f.base_unit ?? 'und',
        fractionable: !!f.fractionable,
        viscosity: f.viscosity || null,
        active: f.active !== 0,
      },
      branch: false,
    });
    if (f.price)
      await api(`/api/catalog/products/${id}/price`, {
        method: 'PUT',
        body: { branchId, priceCents: toCents(f.price) },
        branch: false,
      });
    setEdit(null);
  }, errorMessage);
  return (
    <Card
      actions={
        <Button
          onClick={() => setEdit({ category: 'oil', base_unit: 'L', fractionable: 1, active: 1 })}
          data-testid="new-product"
        >
          Nuevo producto
        </Button>
      }
    >
      {data.length === 0 ? (
        <Empty>Sin productos.</Empty>
      ) : (
        <Table head={['Producto', 'Categoría', 'Unidad', 'Precio', '']}>
          {data.map((p) => (
            <tr key={p.id} className={p.active ? '' : 'opacity-50'}>
              <td className="px-2 py-2">
                {p.name} {p.viscosity && <Badge>{p.viscosity}</Badge>}
              </td>
              <td className="px-2 py-2">{p.category}</td>
              <td className="px-2 py-2">
                {p.base_unit}
                {p.fractionable ? ' (fraccionable)' : ''}
              </td>
              <td className="px-2 py-2">{p.price_cents !== null ? `${money(p.price_cents)} / ${p.base_unit}` : '—'}</td>
              <td className="px-2 py-2 text-right">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setEdit({ ...p, price: p.price_cents !== null ? (p.price_cents / 100).toFixed(2) : '' })
                  }
                >
                  Editar
                </Button>
              </td>
            </tr>
          ))}
        </Table>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Editar producto' : 'Nuevo producto'}>
        {edit && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void a.run();
            }}
          >
            <Field label="Nombre">
              <Input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Marca">
                <Input value={edit.brand ?? ''} onChange={(e) => setEdit({ ...edit, brand: e.target.value })} />
              </Field>
              <Field label="Viscosidad">
                <Input value={edit.viscosity ?? ''} onChange={(e) => setEdit({ ...edit, viscosity: e.target.value })} />
              </Field>
              <Field label="Categoría">
                <Select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>
                  <option value="oil">Aceite</option>
                  <option value="filter">Filtro</option>
                  <option value="wash_supply">Insumo de lavado</option>
                  <option value="accessory">Accesorio</option>
                  <option value="other">Otro</option>
                </Select>
              </Field>
              <Field label="Unidad base">
                <Select value={edit.base_unit} onChange={(e) => setEdit({ ...edit, base_unit: e.target.value })}>
                  <option value="L">Litro</option>
                  <option value="und">Unidad</option>
                  <option value="gal">Galón</option>
                  <option value="ml">ml</option>
                  <option value="kg">kg</option>
                </Select>
              </Field>
              <Field label="Precio por unidad base (S/)">
                <Input
                  inputMode="decimal"
                  value={edit.price ?? ''}
                  onChange={(e) => setEdit({ ...edit, price: e.target.value })}
                />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={!!edit.fractionable}
                onChange={(e) => setEdit({ ...edit, fractionable: e.target.checked ? 1 : 0 })}
              />{' '}
              Se vende fraccionado (granel)
            </label>
            <ErrorText error={a.error} />
            <Button type="submit" className="w-full" disabled={a.busy}>
              Guardar
            </Button>
          </form>
        )}
      </Modal>
    </Card>
  );
}

function Combos() {
  const branchId = sessionStore.use((s) => s.branchId)!;
  const { data } = useQuery<{ id: string; name: string; active: number }>('SELECT * FROM combo ORDER BY name');
  const { data: services } = useQuery<{ id: string; name: string }>(
    'SELECT id, name FROM service WHERE active = 1 ORDER BY name',
  );
  const { data: prices } = useQuery<{ combo_id: string; vehicle_type: string; price_cents: number }>(
    'SELECT combo_id, vehicle_type, price_cents FROM combo_price WHERE branch_id = ?',
    [branchId],
  );
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<{ name: string; serviceIds: string[]; prices: Record<string, string> }>({
    name: '',
    serviceIds: [],
    prices: {},
  });
  const a = useAction(async () => {
    const { id } = await api<{ id: string }>('/api/catalog/combos', {
      body: { name: f.name, items: f.serviceIds.map((refId) => ({ itemKind: 'service', refId, qty: 1 })) },
      branch: false,
    });
    const list = Object.entries(f.prices)
      .filter(([, v]) => v)
      .map(([vehicleType, v]) => ({ vehicleType: vehicleType as VehicleType, priceCents: toCents(v) }));
    if (list.length)
      await api(`/api/catalog/combos/${id}/prices`, { method: 'PUT', body: { branchId, prices: list }, branch: false });
    setOpen(false);
    setF({ name: '', serviceIds: [], prices: {} });
  }, errorMessage);
  return (
    <Card actions={<Button onClick={() => setOpen(true)}>Nuevo combo</Button>}>
      {data.length === 0 ? (
        <Empty>Sin combos.</Empty>
      ) : (
        <ul className="divide-y divide-slate-100 text-sm">
          {data.map((c) => (
            <li key={c.id} className="flex justify-between py-2">
              <span>{c.name}</span>
              <span className="text-slate-600">
                {prices
                  .filter((p) => p.combo_id === c.id)
                  .map((p) => `${VEHICLE_TYPE_LABEL[p.vehicle_type]} ${money(p.price_cents)}`)
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Nuevo combo">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run();
          }}
        >
          <Field label="Nombre">
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          </Field>
          <div className="flex flex-wrap gap-2">
            {services.map((s) => (
              <button
                type="button"
                key={s.id}
                onClick={() =>
                  setF({
                    ...f,
                    serviceIds: f.serviceIds.includes(s.id)
                      ? f.serviceIds.filter((x) => x !== s.id)
                      : [...f.serviceIds, s.id],
                  })
                }
                className={cx(
                  'rounded-full px-3 py-1 text-sm ring-1',
                  f.serviceIds.includes(s.id) ? 'bg-slate-900 text-white ring-slate-900' : 'ring-slate-300',
                )}
              >
                {s.name}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {VEHICLE_TYPES.map((t) => (
              <Field key={t} label={`Precio ${VEHICLE_TYPE_LABEL[t]}`}>
                <Input
                  inputMode="decimal"
                  value={f.prices[t] ?? ''}
                  onChange={(e) => setF({ ...f, prices: { ...f.prices, [t]: e.target.value } })}
                />
              </Field>
            ))}
          </div>
          <ErrorText error={a.error} />
          <Button type="submit" className="w-full" disabled={a.busy || f.serviceIds.length === 0}>
            Guardar
          </Button>
        </form>
      </Modal>
    </Card>
  );
}
