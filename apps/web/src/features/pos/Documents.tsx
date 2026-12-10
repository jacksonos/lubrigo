import { useState } from 'react';
import { useQuery } from '@powersync/react';
import { dateTime, money } from '../../lib/format.ts';
import { Link } from '../../lib/router.tsx';
import { sessionStore } from '../../lib/session.ts';
import { Badge, Card, Empty, PageHeader, Select, Table } from '../../ui/kit.tsx';
import { SUNAT_LABEL, SUNAT_TONE } from './status.ts';

type Row = {
  id: string;
  doc_type: string;
  series: string;
  number: number;
  issue_ts: string;
  customer_name: string | null;
  total_cents: number;
  sunat_status: string;
};
const FILTERS: [string, string][] = [
  ['', 'Todos'],
  ['pending', 'Pendiente de envío'],
  ['accepted', 'Aceptado'],
  ['observed', 'Aceptado con observaciones'],
  ['rejected', 'Rechazado'],
  ['error', 'Reintentando'],
  ['voided', 'Anulado'],
];

export function Documents() {
  const branchId = sessionStore.use((s) => s.branchId) ?? '';
  const [filter, setFilter] = useState('');
  const { data } = useQuery<Row>(
    'SELECT id, doc_type, series, number, issue_ts, customer_name, total_cents, sunat_status FROM electronic_document WHERE branch_id = ? ORDER BY issue_ts DESC LIMIT 300',
    [branchId],
  );
  const rows = data.filter((r) =>
    filter === ''
      ? true
      : filter === 'pending'
        ? r.sunat_status === 'queued' || r.sunat_status === 'sending'
        : r.sunat_status === filter,
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Comprobantes"
        actions={
          <Select value={filter} onChange={(e) => setFilter(e.target.value)} data-testid="doc-filter">
            {FILTERS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        }
      />
      <Card>
        {rows.length === 0 ? (
          <Empty>Sin comprobantes.</Empty>
        ) : (
          <Table head={['Número', 'Fecha', 'Cliente', 'Total', 'Estado SUNAT']}>
            {rows.map((r) => (
              <tr key={r.id} data-testid={`doc-${r.series}-${r.number}`}>
                <td className="px-2 py-2 font-medium">
                  <Link to={`/documents/${r.id}`} className="underline">
                    {r.series}-{String(r.number).padStart(8, '0')}
                  </Link>
                </td>
                <td className="px-2 py-2">{dateTime(r.issue_ts)}</td>
                <td className="px-2 py-2">{r.customer_name ?? 'CLIENTES VARIOS'}</td>
                <td className="px-2 py-2">{money(r.total_cents)}</td>
                <td className="px-2 py-2">
                  <Badge
                    tone={SUNAT_TONE[r.sunat_status] ?? 'slate'}
                    data-testid={`doc-status-${r.series}-${r.number}`}
                  >
                    {SUNAT_LABEL[r.sunat_status] ?? r.sunat_status}
                  </Badge>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
