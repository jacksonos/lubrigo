import { useState } from 'react';
import { useQuery } from '@powersync/react';
import { can } from '@lubriflow/domain';
import { dateTime, money } from '../../lib/format.ts';
import { api, errorMessage } from '../../lib/http.ts';
import { deviceId } from '../../lib/device.ts';
import { Link } from '../../lib/router.tsx';
import { currentRole, sessionStore } from '../../lib/session.ts';
import { Badge, Button, Card, Empty, ErrorText, Field, Input, Modal, useAction } from '../../ui/kit.tsx';
import { METHOD_LABEL, type PayMethod } from './actions.ts';
import { SUNAT_LABEL, SUNAT_TONE } from './status.ts';

type Doc = {
  id: string;
  sale_id: string;
  doc_type: string;
  series: string;
  number: number;
  issue_ts: string;
  customer_doc_type: string | null;
  customer_doc_number: string | null;
  customer_name: string | null;
  total_cents: number;
  base_cents: number;
  igv_cents: number;
  modifies_id: string | null;
  reason: string | null;
  sunat_status: string;
  provider_message: string | null;
};
const DOC_LABEL: Record<string, string> = {
  boleta: 'BOLETA DE VENTA ELECTRÓNICA',
  factura: 'FACTURA ELECTRÓNICA',
  nc_b: 'NOTA DE CRÉDITO ELECTRÓNICA',
  nc_f: 'NOTA DE CRÉDITO ELECTRÓNICA',
};

export function DocumentView({ params }: { params: Record<string, string> }) {
  const id = params.id!;
  const branchId = sessionStore.use((s) => s.branchId) ?? '';
  const online = sessionStore.use((s) => s.online);
  const session = sessionStore.use((s) => s.session);
  const role = currentRole();
  const { data: docs } = useQuery<Doc>('SELECT * FROM electronic_document WHERE id = ?', [id]);
  const doc = docs[0];
  const { data: lines } = useQuery<{
    id: string;
    description: string;
    qty: number;
    unit_price_cents: number;
    total_cents: number;
  }>('SELECT id, description, qty, unit_price_cents, total_cents FROM sale_line WHERE sale_id = ?', [
    doc?.sale_id ?? '',
  ]);
  const { data: pays } = useQuery<{
    id: string;
    method: PayMethod;
    amount_cents: number;
    received_cents: number | null;
    change_cents: number;
  }>('SELECT id, method, amount_cents, received_cents, change_cents FROM payment WHERE sale_id = ?', [
    doc?.sale_id ?? '',
  ]);
  const { data: sales } = useQuery<{ discount_cents: number; gross_cents: number; on_credit: number }>(
    'SELECT discount_cents, gross_cents, on_credit FROM sale WHERE id = ?',
    [doc?.sale_id ?? ''],
  );
  const { data: tenants } = useQuery<{ ruc: string; legal_name: string; trade_name: string | null }>(
    'SELECT ruc, legal_name, trade_name FROM tenant LIMIT 1',
  );
  const { data: open } = useQuery<{ id: string }>(
    "SELECT s.id FROM cash_session s JOIN terminal t ON t.id = s.terminal_id WHERE t.device_id = ? AND s.status = 'open' LIMIT 1",
    [deviceId()],
  );
  const [ncOpen, setNcOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState(false);
  const nc = useAction(async () => {
    await api('/api/pos/credit-notes', {
      body: { documentId: id, reason: reason.trim(), refundSessionId: refund && open[0] ? open[0].id : undefined },
    });
    setNcOpen(false);
  }, errorMessage);

  if (!doc) return <Empty>Comprobante no encontrado en este dispositivo.</Empty>;
  const t = tenants[0];
  const branch = session?.branches.find((b) => b.id === branchId);
  const sale = sales[0];
  const canNc =
    (role === 'OWN' || role === 'MGR' || (role && can(role, 'pos.creditNote'))) &&
    online &&
    (doc.sunat_status === 'accepted' || doc.sunat_status === 'observed') &&
    (doc.doc_type === 'boleta' || doc.doc_type === 'factura');
  const label = `${doc.series}-${String(doc.number).padStart(8, '0')}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link to="/documents" className="text-sm underline">
          ← Comprobantes
        </Link>
        <div className="flex gap-2">
          {canNc && (
            <Button variant="secondary" onClick={() => setNcOpen(true)} data-testid="credit-note">
              Nota de crédito
            </Button>
          )}
          <Button onClick={() => window.print()} data-testid="print">
            Imprimir
          </Button>
        </div>
      </div>
      <Card className="mx-auto max-w-md print:shadow-none print:ring-0">
        <div data-testid="receipt" className="space-y-3 text-sm">
          <div className="text-center">
            <p className="text-base font-semibold">{t?.trade_name || t?.legal_name}</p>
            {t?.trade_name && <p className="text-xs">{t.legal_name}</p>}
            <p className="text-xs">RUC {t?.ruc}</p>
            <p className="text-xs">{branch?.name}</p>
            <p className="mt-2 font-semibold">{DOC_LABEL[doc.doc_type]}</p>
            <p className="text-base font-semibold" data-testid="doc-number">
              {label}
            </p>
          </div>
          <div className="text-xs">
            <p>Fecha: {dateTime(doc.issue_ts)}</p>
            <p>
              Cliente: {doc.customer_name ?? 'CLIENTES VARIOS'}
              {doc.customer_doc_type && doc.customer_doc_type !== 'NONE'
                ? ` · ${doc.customer_doc_type} ${doc.customer_doc_number ?? ''}`
                : ''}
            </p>
            {doc.reason && <p>Motivo: {doc.reason}</p>}
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-300 text-left">
                <th>Descripción</th>
                <th className="text-right">Cant.</th>
                <th className="text-right">P.Unit</th>
                <th className="text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.description}</td>
                  <td className="text-right">{l.qty}</td>
                  <td className="text-right">{money(l.unit_price_cents)}</td>
                  <td className="text-right">{money(l.total_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="space-y-0.5 border-t border-slate-300 pt-2 text-xs">
            {!!sale?.discount_cents && <Line label="Descuento" value={`− ${money(sale.discount_cents)}`} />}
            <Line label="Op. gravada" value={money(doc.base_cents)} />
            <Line label="IGV" value={money(doc.igv_cents)} />
            <div className="flex justify-between text-base font-semibold">
              <dt>Total</dt>
              <dd data-testid="doc-total">{money(doc.total_cents)}</dd>
            </div>
          </dl>
          <div className="text-xs">
            {pays.map((p) => (
              <p key={p.id}>
                {METHOD_LABEL[p.method]}: {money(p.amount_cents)}
                {p.received_cents != null && p.change_cents > 0
                  ? ` (recibido ${money(p.received_cents)}, vuelto ${money(p.change_cents)})`
                  : ''}
              </p>
            ))}
            {sale?.on_credit ? <p>Venta a crédito</p> : null}
          </div>
          <div className="text-center print:hidden">
            <Badge tone={SUNAT_TONE[doc.sunat_status] ?? 'slate'} data-testid="doc-status">
              {SUNAT_LABEL[doc.sunat_status] ?? doc.sunat_status}
            </Badge>
            {doc.provider_message && <p className="mt-1 text-xs text-slate-500">{doc.provider_message}</p>}
          </div>
          <p className="hidden text-center text-xs print:block">Estado SUNAT: {SUNAT_LABEL[doc.sunat_status]}</p>
        </div>
      </Card>
      <Modal open={ncOpen} onClose={() => setNcOpen(false)} title={`Nota de crédito de ${label}`}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void nc.run();
          }}
        >
          <Field label="Motivo">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} required data-testid="nc-reason" />
          </Field>
          {open[0] && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={refund} onChange={(e) => setRefund(e.target.checked)} />
              Devolver el dinero desde la caja abierta
            </label>
          )}
          <ErrorText error={nc.error} />
          <Button type="submit" disabled={nc.busy || !reason.trim()} data-testid="nc-submit">
            Emitir nota de crédito
          </Button>
        </form>
      </Modal>
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
