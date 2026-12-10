import { useState } from 'react';
import { useQuery } from '@powersync/react';
import {
  can,
  discountRatio,
  isValidDni,
  isValidRuc,
  resolveSettings,
  toCents,
  totals,
  uuidv7,
} from '@lubriflow/domain';
import { verifyCollaboratorPin } from '../../lib/actor.ts';
import { deviceId } from '../../lib/device.ts';
import { useSellables } from '../../lib/catalog.ts';
import { money } from '../../lib/format.ts';
import { errorMessage } from '../../lib/http.ts';
import { Link, navigate } from '../../lib/router.tsx';
import { currentRole, sessionStore } from '../../lib/session.ts';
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
  useAction,
} from '../../ui/kit.tsx';
import { createSale, METHODS, METHOD_LABEL, openSession, type NewCustomer, type PayMethod } from './actions.ts';

type Terminal = { id: string; name: string };
type CashSession = { id: string; opening_float_cents: number; opened_at: string };
type ReadyOrder = { id: string; code: string; plate: string; customer_id: string | null; customer_name: string | null };
type OrderItem = {
  id: string;
  item_kind: 'service' | 'product' | 'combo';
  ref_id: string;
  description: string;
  qty: number;
  unit_price_cents: number;
};
type Customer = { id: string; doc_type: string; doc_number: string | null; name: string };
type Series = { id: string; code: string; last_number: number };
type PayRow = { key: string; method: PayMethod; amount: string; received: string; reference: string };

const num = (v: string) => {
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};
const cents = (v: string) => (v.trim() === '' || Number.isNaN(num(v)) ? 0 : toCents(num(v)));

export function Pos() {
  const terminal = useTerminal();
  if (!terminal)
    return (
      <div className="space-y-4">
        <PageHeader title="Cobrar" />
        <Empty>
          <span data-testid="no-terminal">Este dispositivo no está vinculado a una caja (terminal).</span>{' '}
          <Link to="/admin/branch" className="font-medium underline">
            Configurar en Sucursal
          </Link>
        </Empty>
      </div>
    );
  return <PosTerminal terminal={terminal} />;
}

function useTerminal(): Terminal | undefined {
  const branchId = sessionStore.use((s) => s.branchId);
  const { data } = useQuery<Terminal>(
    'SELECT id, name FROM terminal WHERE branch_id = ? AND device_id = ? AND active = 1 LIMIT 1',
    [branchId ?? '', deviceId()],
  );
  return data[0];
}

function PosTerminal({ terminal }: { terminal: Terminal }) {
  const { data: sessions } = useQuery<CashSession>(
    "SELECT id, opening_float_cents, opened_at FROM cash_session WHERE terminal_id = ? AND status = 'open' LIMIT 1",
    [terminal.id],
  );
  const open = sessions[0];
  return (
    <div className="space-y-4">
      <PageHeader title="Cobrar" subtitle={`Caja: ${terminal.name}`} />
      {open ? <Checkout terminal={terminal} session={open} /> : <OpenForm terminal={terminal} />}
    </div>
  );
}

function OpenForm({ terminal }: { terminal: Terminal }) {
  const [float, setFloat] = useState('');
  const act = useAction(() => openSession(terminal.id, cents(float)), errorMessage);
  return (
    <Card title="Abrir caja">
      <form
        className="flex max-w-sm items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void act.run();
        }}
      >
        <Field label="Fondo de caja (S/)">
          <Input
            inputMode="decimal"
            value={float}
            onChange={(e) => setFloat(e.target.value)}
            placeholder="0.00"
            required
            data-testid="float"
          />
        </Field>
        <Button type="submit" disabled={act.busy || Number.isNaN(num(float))} data-testid="open-session">
          Abrir caja
        </Button>
      </form>
      <ErrorText error={act.error} />
    </Card>
  );
}

function Checkout({ terminal, session }: { terminal: Terminal; session: CashSession }) {
  const branchId = sessionStore.use((s) => s.branchId) ?? '';
  const tenantSettings = sessionStore.use((s) => s.session?.tenant.settings);
  const settings = resolveSettings(tenantSettings);
  const role = currentRole();

  // Source: ready order or counter sale.
  const [orderId, setOrderId] = useState<string | null>(() => new URLSearchParams(location.search).get('order'));
  const [source, setSource] = useState<'order' | 'counter'>('order');
  const { data: readyOrders } = useQuery<ReadyOrder>(
    `SELECT o.id, o.code, v.plate, o.customer_id, c.name AS customer_name FROM service_order o
     JOIN vehicle v ON v.id = o.vehicle_id LEFT JOIN customer c ON c.id = o.customer_id
     WHERE o.branch_id = ? AND o.status = 'ready' ORDER BY o.status_since`,
    [branchId],
  );
  const order = source === 'order' ? readyOrders.find((o) => o.id === orderId) : undefined;
  const { data: orderItems } = useQuery<OrderItem>(
    "SELECT id, item_kind, ref_id, description, qty, unit_price_cents FROM service_order_item WHERE order_id = ? AND approval = 'approved' ORDER BY created_at",
    [order?.id ?? ''],
  );
  const sellables = useSellables(branchId, 'car').filter((s) => s.kind === 'product' && s.priceCents != null);
  const [cart, setCart] = useState<Record<string, string>>({});

  const lines =
    source === 'order'
      ? orderItems.map((i) => ({
          kind: i.item_kind,
          refId: i.ref_id,
          orderItemId: i.id,
          description: i.description,
          qty: i.qty,
          unitPriceCents: i.unit_price_cents,
        }))
      : sellables
          .filter((s) => cart[s.refId] !== undefined && num(cart[s.refId]!) > 0)
          .map((s) => ({
            kind: s.kind,
            refId: s.refId,
            orderItemId: null,
            description: s.name,
            qty: num(cart[s.refId]!),
            unitPriceCents: s.priceCents!,
          }));

  // Customer: explicit pick wins; otherwise the order's customer.
  const [pick, setPick] = useState<string | null | undefined>(undefined);
  const [newCustomer, setNewCustomer] = useState<NewCustomer | null>(null);
  const customerId = pick !== undefined ? pick : (order?.customer_id ?? null);
  const { data: dbCustomers } = useQuery<Customer>('SELECT id, doc_type, doc_number, name FROM customer WHERE id = ?', [
    customerId ?? '',
  ]);
  const customer: Customer | null =
    newCustomer && customerId === newCustomer.customerId
      ? {
          id: newCustomer.customerId,
          doc_type: newCustomer.docType,
          doc_number: newCustomer.docNumber,
          name: newCustomer.name,
        }
      : (dbCustomers[0] ?? null);
  const hasRuc = customer?.doc_type === 'RUC' && !!customer.doc_number && isValidRuc(customer.doc_number);
  const hasDni = customer?.doc_type === 'DNI' && !!customer.doc_number && isValidDni(customer.doc_number);

  const [docChoice, setDocChoice] = useState<'boleta' | 'factura'>('boleta');
  const docType = hasRuc ? docChoice : 'boleta';
  const { data: seriesRows } = useQuery<Series>(
    'SELECT id, code, last_number FROM document_series WHERE terminal_id = ? AND doc_type = ? AND active = 1 LIMIT 1',
    [terminal.id, docType],
  );
  const series = seriesRows[0];

  // Discount with approval (RN-019).
  const [discount, setDiscount] = useState('');
  const [approval, setApproval] = useState<{ cents: number; by: string } | null>(null);
  const [approveOpen, setApproveOpen] = useState(false);
  const discountCents = cents(discount);
  const t = totals(
    lines.map((l) => ({ unitPrice: l.unitPriceCents, qty: l.qty })),
    discountCents,
    settings.igvRate,
  );
  const ratio = discountRatio(t.gross, discountCents);
  const needsApproval = ratio > settings.discountApprovalRatio && !(role && can(role, 'pos.discountAny'));
  const approvedBy = needsApproval && approval?.cents === discountCents ? approval.by : null;

  // Payments.
  const [pays, setPays] = useState<PayRow[]>([
    { key: uuidv7(), method: 'cash', amount: '', received: '', reference: '' },
  ]);
  const paid = pays.reduce((s, p) => s + cents(p.amount), 0);
  const remaining = t.total - paid;
  const setPay = (key: string, patch: Partial<PayRow>) =>
    setPays((ps) => ps.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const completeCash = () => {
    const rest = t.total - pays.filter((p) => p.method !== 'cash').reduce((s, p) => s + cents(p.amount), 0);
    const amount = (Math.max(0, rest) / 100).toFixed(2);
    setPays((ps) => {
      const i = ps.findIndex((p) => p.method === 'cash');
      if (i >= 0) return ps.map((p, j) => (j === i ? { ...p, amount } : p));
      return [...ps, { key: uuidv7(), method: 'cash', amount, received: '', reference: '' }];
    });
  };

  // Credit (RN-027).
  const { data: creditLines } = useQuery<{ limit_cents: number; term_days: number }>(
    'SELECT limit_cents, term_days FROM customer_credit_line WHERE customer_id = ? AND active = 1',
    [customerId ?? ''],
  );
  const { data: owed } = useQuery<{ s: number }>(
    "SELECT COALESCE(SUM(balance_cents), 0) AS s FROM account_receivable WHERE customer_id = ? AND status = 'open'",
    [customerId ?? ''],
  );
  const creditLine = creditLines[0];
  const available = creditLine ? creditLine.limit_cents - (owed[0]?.s ?? 0) : 0;
  const creditAllowed = !!creditLine && !!role && can(role, 'pos.credit') && !newCustomer?.customerId.startsWith('-');
  const [onCreditChoice, setOnCredit] = useState(false);
  const onCredit = onCreditChoice && creditAllowed;

  // Validation identical to the server.
  const problems: string[] = [];
  if (lines.length === 0) problems.push('Agrega al menos un ítem.');
  if (t.total <= 0) problems.push('El total debe ser mayor a cero.');
  if (!series)
    problems.push(`No hay una serie de ${docType} activa para esta caja. Pide al dueño crearla en Sucursal.`);
  if (docType === 'boleta' && t.total >= settings.boletaDniThresholdCents && !hasDni && !hasRuc)
    problems.push(`La boleta desde ${money(settings.boletaDniThresholdCents)} requiere un cliente con DNI o RUC.`);
  if (discountCents > t.gross) problems.push('El descuento supera el monto.');
  if (needsApproval && !approvedBy) problems.push('El descuento requiere aprobación de un encargado.');
  if (onCredit ? paid > t.total : paid !== t.total)
    problems.push(onCredit ? 'Los pagos superan el total.' : `Los pagos (${money(paid)}) deben sumar el total.`);
  if (onCredit && t.total - paid > available) problems.push('Supera el crédito disponible del cliente.');
  for (const p of pays) {
    if (p.method === 'cash' && p.received.trim() !== '' && cents(p.received) < cents(p.amount))
      problems.push('El efectivo recibido es menor al monto.');
  }

  const act = useAction(async () => {
    const payments = pays
      .filter((p) => cents(p.amount) > 0)
      .map((p) => ({
        method: p.method,
        amountCents: cents(p.amount),
        receivedCents: p.method === 'cash' && p.received.trim() !== '' ? cents(p.received) : null,
        reference: p.method !== 'cash' && p.reference.trim() ? p.reference.trim() : null,
      }));
    const id = await createSale({
      sessionId: session.id,
      terminalId: terminal.id,
      orderId: source === 'order' ? (order?.id ?? null) : null,
      customerId,
      newCustomer: newCustomer && customerId === newCustomer.customerId ? newCustomer : null,
      lines,
      discountCents,
      discountApprovedBy: approvedBy,
      onCredit,
      payments,
      document: { docType, seriesId: series!.id, series: series!.code, number: series!.last_number + 1 },
      igvRate: settings.igvRate,
    });
    navigate(`/documents/${id}`);
  }, errorMessage);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-4">
        <Card title="Qué se cobra">
          <div className="mb-3 flex gap-2">
            <Button
              variant={source === 'order' ? 'primary' : 'secondary'}
              onClick={() => setSource('order')}
              data-testid="pos-source-order"
            >
              Orden lista
            </Button>
            <Button
              variant={source === 'counter' ? 'primary' : 'secondary'}
              onClick={() => setSource('counter')}
              data-testid="pos-source-counter"
            >
              Venta de mostrador
            </Button>
          </div>
          {source === 'order' ? (
            <>
              {readyOrders.length === 0 ? (
                <Empty>No hay órdenes listas para cobrar.</Empty>
              ) : (
                <ul className="mb-3 space-y-1">
                  {readyOrders.map((o) => (
                    <li key={o.id}>
                      <button
                        onClick={() => {
                          setOrderId(o.id);
                          setPick(undefined);
                        }}
                        data-testid={`pos-order-${o.plate}`}
                        className={`w-full rounded-lg px-3 py-2 text-left text-sm ring-1 ${o.id === order?.id ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white ring-slate-200 hover:bg-slate-50'}`}
                      >
                        {o.plate} · {o.code}
                        {o.customer_name ? ` · ${o.customer_name}` : ''}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {sellables.map((s) => (
                  <Button
                    key={s.refId}
                    size="sm"
                    variant="secondary"
                    data-testid={`product-${s.name}`}
                    onClick={() => setCart((c) => ({ ...c, [s.refId]: String((num(c[s.refId] ?? '0') || 0) + 1) }))}
                  >
                    {s.name} · {money(s.priceCents)}
                  </Button>
                ))}
                {sellables.length === 0 && <Empty>No hay productos vendibles con precio en esta sucursal.</Empty>}
              </div>
            </div>
          )}
          {lines.length > 0 && (
            <ul className="mt-3 divide-y divide-slate-100 text-sm" data-testid="pos-lines">
              {lines.map((l) => {
                const s = sellables.find((x) => x.refId === l.refId);
                return (
                  <li key={l.orderItemId ?? l.refId} className="flex items-center justify-between gap-2 py-2">
                    <span className="flex-1">{l.description}</span>
                    {source === 'counter' ? (
                      <>
                        <Input
                          className="w-20 !py-1.5"
                          type="number"
                          min={s?.fractionable ? 0.01 : 1}
                          step={s?.fractionable ? 0.1 : 1}
                          value={cart[l.refId] ?? ''}
                          onChange={(e) => setCart((c) => ({ ...c, [l.refId]: e.target.value }))}
                          data-testid={`qty-${l.description}`}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setCart((c) => {
                              const { [l.refId]: _removed, ...rest } = c;
                              return rest;
                            })
                          }
                        >
                          ✕
                        </Button>
                      </>
                    ) : (
                      <span className="text-slate-500">× {l.qty}</span>
                    )}
                    <span className="w-24 text-right">{money(Math.round(l.unitPriceCents * l.qty))}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <CustomerCard
          customer={customer}
          onPick={(id, nc) => {
            setPick(id);
            setNewCustomer(nc);
            setOnCredit(false);
          }}
        />
      </div>

      <div className="space-y-4">
        <Card title="Comprobante y descuento">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tipo" hint={hasRuc ? undefined : 'La factura requiere un cliente con RUC.'}>
              <Select
                value={docType}
                onChange={(e) => setDocChoice(e.target.value as 'boleta' | 'factura')}
                data-testid="doc-type"
              >
                <option value="boleta">Boleta</option>
                <option value="factura" disabled={!hasRuc}>
                  Factura
                </option>
              </Select>
            </Field>
            <Field
              label="Descuento (S/)"
              hint={discountCents > 0 ? `${(ratio * 100).toFixed(1)} % del total` : undefined}
            >
              <Input
                inputMode="decimal"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                placeholder="0.00"
                data-testid="discount"
              />
            </Field>
          </div>
          {series ? (
            <p className="mt-2 text-sm text-slate-500" data-testid="next-number">
              Próximo número: {series.code}-{String(series.last_number + 1).padStart(8, '0')}
            </p>
          ) : (
            <p className="mt-2 text-sm text-amber-700" data-testid="no-series">
              Esta caja no tiene serie de {docType} activa. Pide al dueño crearla en Sucursal.
            </p>
          )}
          {needsApproval && (
            <div className="mt-3 flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              <span className="flex-1">
                {approvedBy
                  ? 'Descuento aprobado.'
                  : `Descuento mayor a ${(settings.discountApprovalRatio * 100).toFixed(0)} %: requiere aprobación.`}
              </span>
              {!approvedBy && (
                <Button size="sm" onClick={() => setApproveOpen(true)} data-testid="approve-discount">
                  Aprobar
                </Button>
              )}
            </div>
          )}
        </Card>

        <Card
          title="Pagos"
          actions={
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={completeCash} data-testid="complete-cash">
                Completar en efectivo
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setPays((ps) => [...ps, { key: uuidv7(), method: 'yape', amount: '', received: '', reference: '' }])
                }
                data-testid="add-payment"
              >
                + Pago
              </Button>
            </div>
          }
        >
          <div className="space-y-2">
            {pays.map((p, i) => {
              const change = p.method === 'cash' && p.received.trim() !== '' ? cents(p.received) - cents(p.amount) : 0;
              return (
                <div key={p.key} className="grid grid-cols-[8rem_1fr_1fr_auto] items-start gap-2">
                  <Select
                    value={p.method}
                    onChange={(e) => setPay(p.key, { method: e.target.value as PayMethod })}
                    data-testid={`pay-method-${i}`}
                  >
                    {METHODS.map((m) => (
                      <option key={m} value={m}>
                        {METHOD_LABEL[m]}
                      </option>
                    ))}
                  </Select>
                  <Input
                    inputMode="decimal"
                    placeholder="Monto"
                    value={p.amount}
                    onChange={(e) => setPay(p.key, { amount: e.target.value })}
                    data-testid={`pay-amount-${i}`}
                  />
                  {p.method === 'cash' ? (
                    <div>
                      <Input
                        inputMode="decimal"
                        placeholder="Recibido"
                        value={p.received}
                        onChange={(e) => setPay(p.key, { received: e.target.value })}
                        data-testid={`pay-received-${i}`}
                      />
                      {change > 0 && (
                        <p className="mt-1 text-xs text-slate-600" data-testid={`pay-change-${i}`}>
                          Vuelto: {money(change)}
                        </p>
                      )}
                    </div>
                  ) : (
                    <Input
                      placeholder="Referencia"
                      value={p.reference}
                      onChange={(e) => setPay(p.key, { reference: e.target.value })}
                      data-testid={`pay-reference-${i}`}
                    />
                  )}
                  {pays.length > 1 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setPays((ps) => ps.filter((x) => x.key !== p.key))}
                    >
                      ✕
                    </Button>
                  ) : (
                    <span />
                  )}
                </div>
              );
            })}
          </div>
          {creditLine && (
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={onCredit}
                disabled={!creditAllowed}
                onChange={(e) => setOnCredit(e.target.checked)}
                data-testid="on-credit"
              />
              Venta a crédito <Badge tone="blue">Disponible {money(available)}</Badge>
            </label>
          )}
        </Card>

        <Card>
          <dl className="space-y-1 text-sm">
            <Row label="Subtotal" value={money(t.gross)} />
            {t.discount > 0 && <Row label="Descuento" value={`− ${money(t.discount)}`} />}
            <Row label="Base" value={money(t.base)} />
            <Row label="IGV" value={money(t.igv)} />
            <div className="flex justify-between border-t border-slate-200 pt-2 text-lg font-semibold">
              <dt>Total</dt>
              <dd data-testid="pos-total">{money(t.total)}</dd>
            </div>
            <Row label={onCredit ? 'A crédito' : 'Falta por cobrar'} value={money(Math.max(0, remaining))} />
          </dl>
          {problems.length > 0 && (
            <ul className="mt-3 list-disc space-y-0.5 pl-5 text-xs text-amber-700" data-testid="pos-problems">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <Button
            size="lg"
            className="mt-3 w-full"
            disabled={act.busy || problems.length > 0}
            onClick={() => void act.run()}
            data-testid="emit"
          >
            Emitir {docType}
          </Button>
          <div className="mt-2">
            <ErrorText error={act.error} />
          </div>
        </Card>
      </div>
      <ApproveModal
        open={approveOpen}
        onClose={() => setApproveOpen(false)}
        onApproved={(by) => {
          setApproval({ cents: discountCents, by });
          setApproveOpen(false);
        }}
      />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-slate-500">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function CustomerCard({
  customer,
  onPick,
}: {
  customer: Customer | null;
  onPick: (id: string | null, nc: NewCustomer | null) => void;
}) {
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ docType: 'DNI' as 'DNI' | 'RUC', docNumber: '', name: '' });
  const term = `%${q.trim()}%`;
  const { data: results } = useQuery<Customer>(
    'SELECT id, doc_type, doc_number, name FROM customer WHERE doc_number LIKE ? OR name LIKE ? ORDER BY name LIMIT 6',
    [term, term],
  );
  const validDoc = form.docType === 'DNI' ? isValidDni(form.docNumber) : isValidRuc(form.docNumber);
  return (
    <Card
      title="Cliente"
      actions={
        customer && (
          <Button size="sm" variant="ghost" onClick={() => onPick(null, null)}>
            Quitar
          </Button>
        )
      }
    >
      {customer ? (
        <p className="text-sm" data-testid="customer-selected">
          <span className="font-medium">{customer.name}</span>{' '}
          <span className="text-slate-500">
            {customer.doc_type !== 'NONE' ? `${customer.doc_type} ${customer.doc_number ?? ''}` : 'sin documento'}
          </span>
        </p>
      ) : (
        <p className="text-sm text-slate-500">Sin cliente (CLIENTES VARIOS).</p>
      )}
      <div className="mt-3 space-y-2">
        <Input
          placeholder="Buscar por documento o nombre"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          data-testid="customer-search"
        />
        {q.trim().length >= 2 && (
          <ul className="space-y-1">
            {results.map((c) => (
              <li key={c.id}>
                <button
                  className="w-full rounded-lg px-3 py-2 text-left text-sm ring-1 ring-slate-200 hover:bg-slate-50"
                  data-testid={`customer-result-${c.doc_number ?? c.name}`}
                  onClick={() => {
                    onPick(c.id, null);
                    setQ('');
                  }}
                >
                  {c.name} · {c.doc_type} {c.doc_number}
                </button>
              </li>
            ))}
            {results.length === 0 && <li className="text-xs text-slate-500">Sin resultados.</li>}
          </ul>
        )}
        <Button size="sm" variant="secondary" onClick={() => setAdding((a) => !a)} data-testid="customer-new">
          Cliente nuevo
        </Button>
        {adding && (
          <form
            className="grid gap-2 sm:grid-cols-[6rem_1fr_1fr_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              onPick(null, null);
              const customerId = uuidv7();
              onPick(customerId, {
                customerId,
                docType: form.docType,
                docNumber: form.docNumber,
                name: form.name.trim(),
              });
              setAdding(false);
              setForm({ docType: 'DNI', docNumber: '', name: '' });
            }}
          >
            <Select
              value={form.docType}
              onChange={(e) => setForm({ ...form, docType: e.target.value as 'DNI' | 'RUC' })}
              data-testid="customer-doc-type"
            >
              <option value="DNI">DNI</option>
              <option value="RUC">RUC</option>
            </Select>
            <Input
              placeholder="Documento"
              inputMode="numeric"
              value={form.docNumber}
              onChange={(e) => setForm({ ...form, docNumber: e.target.value })}
              data-testid="customer-doc"
            />
            <Input
              placeholder="Nombre o razón social"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              data-testid="customer-name"
            />
            <Button type="submit" disabled={!validDoc || !form.name.trim()} data-testid="customer-add">
              Usar
            </Button>
          </form>
        )}
      </div>
    </Card>
  );
}

function ApproveModal({
  open,
  onClose,
  onApproved,
}: {
  open: boolean;
  onClose: () => void;
  onApproved: (collaboratorId: string) => void;
}) {
  const branchId = sessionStore.use((s) => s.branchId) ?? '';
  const { data: mgrs } = useQuery<{ id: string; full_name: string }>(
    "SELECT id, full_name FROM collaborator WHERE branch_id = ? AND role = 'MGR' AND active = 1 AND pin_hash IS NOT NULL ORDER BY full_name",
    [branchId],
  );
  const [who, setWho] = useState('');
  const [pin, setPin] = useState('');
  const act = useAction(
    async () => {
      const id = who || mgrs[0]?.id;
      if (!id) throw new Error('no manager');
      const r = await verifyCollaboratorPin(id, pin);
      setPin('');
      if (r.ok) return onApproved(id);
      throw new Error(
        r.reason === 'locked'
          ? `Bloqueado hasta las ${new Date(r.until).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}`
          : `PIN incorrecto. Intentos restantes: ${r.remaining}`,
      );
    },
    (e) => (e instanceof Error ? e.message : 'Error'),
  );
  return (
    <Modal open={open} onClose={onClose} title="Aprobar descuento">
      {mgrs.length === 0 ? (
        <Empty>No hay encargados (MGR) con PIN en esta sucursal.</Empty>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run();
          }}
        >
          <Field label="Encargado">
            <Select value={who || mgrs[0]!.id} onChange={(e) => setWho(e.target.value)} data-testid="approve-who">
              {mgrs.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="PIN">
            <Input
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              data-testid="approve-pin"
              autoFocus
            />
          </Field>
          <ErrorText error={act.error} />
          <Button type="submit" disabled={act.busy || pin.length < 4} data-testid="approve-submit">
            Aprobar
          </Button>
        </form>
      )}
    </Modal>
  );
}
