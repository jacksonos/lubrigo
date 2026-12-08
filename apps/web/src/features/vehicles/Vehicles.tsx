import { useState } from 'react';
import { useQuery } from '@powersync/react';
import { STATUS_LABEL, type OrderStatus } from '@lubriflow/domain';
import { date, dateTime, VEHICLE_TYPE_LABEL } from '../../lib/format.ts';
import { Link } from '../../lib/router.tsx';
import { Badge, Card, Empty, Input, PageHeader } from '../../ui/kit.tsx';

type Row = {
  id: string;
  plate: string;
  vehicle_type: string;
  make: string | null;
  model: string | null;
  last_km: number | null;
  next_service_km: number | null;
  next_service_date: string | null;
  owner: string | null;
  phone: string | null;
};

export function Vehicles() {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const { data } = useQuery<Row>(
    `SELECT v.*, (SELECT c.name FROM vehicle_driver d JOIN customer c ON c.id = d.customer_id WHERE d.vehicle_id = v.id LIMIT 1) AS owner,
            (SELECT c.phone FROM vehicle_driver d JOIN customer c ON c.id = d.customer_id WHERE d.vehicle_id = v.id LIMIT 1) AS phone
     FROM vehicle v WHERE v.plate LIKE ? OR v.make LIKE ? OR v.model LIKE ? OR EXISTS (
       SELECT 1 FROM vehicle_driver d JOIN customer c ON c.id = d.customer_id WHERE d.vehicle_id = v.id AND (c.name LIKE ? OR c.doc_number LIKE ?))
     ORDER BY v.created_at DESC LIMIT 100`,
    [`%${q.toUpperCase().replace(/[\s-]/g, '')}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`],
  );
  const { data: history } = useQuery<{
    id: string;
    code: string;
    status: OrderStatus;
    created_client_ts: string;
    km: number | null;
    services: string | null;
  }>(
    `SELECT o.id, o.code, o.status, o.created_client_ts, o.km,
       (SELECT group_concat(description, ', ') FROM service_order_item i WHERE i.order_id = o.id AND i.approval = 'approved') AS services
     FROM service_order o WHERE o.vehicle_id = ? ORDER BY o.created_client_ts DESC`,
    [sel ?? ''],
  );
  return (
    <div>
      <PageHeader title="Vehículos y clientes" subtitle="Historial por placa y próximo mantenimiento" />
      <Input
        className="mb-3 max-w-md"
        placeholder="Buscar placa, marca, cliente o documento"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          {data.length === 0 ? (
            <Empty>Sin resultados.</Empty>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.map((v) => {
                const due = v.next_service_date && new Date(v.next_service_date) < new Date();
                return (
                  <li key={v.id}>
                    <button
                      onClick={() => setSel(v.id)}
                      className={`flex w-full items-center justify-between gap-2 px-1 py-2 text-left text-sm hover:bg-slate-50 ${sel === v.id ? 'bg-slate-50' : ''}`}
                    >
                      <span>
                        <span className="font-semibold tracking-wider">{v.plate}</span>{' '}
                        <span className="text-slate-500">
                          {VEHICLE_TYPE_LABEL[v.vehicle_type]} {v.make} {v.model}
                        </span>
                        <span className="block text-xs text-slate-500">
                          {v.owner ?? 'Sin cliente'}
                          {v.phone ? ` · ${v.phone}` : ''}
                        </span>
                      </span>
                      {due ? (
                        <Badge tone="amber">mantenimiento vencido</Badge>
                      ) : v.next_service_km ? (
                        <Badge>próx. {v.next_service_km} km</Badge>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {sel && (
          <Card title="Historial">
            {history.length === 0 ? (
              <Empty>Sin órdenes.</Empty>
            ) : (
              <ul className="space-y-2 text-sm">
                {history.map((h) => (
                  <li key={h.id}>
                    <Link to={`/orders/${h.id}`} className="block rounded-lg bg-slate-50 p-2 hover:bg-slate-100">
                      <span className="font-medium">{h.code}</span> · {dateTime(h.created_client_ts)} ·{' '}
                      {STATUS_LABEL[h.status]}
                      {h.km ? ` · ${h.km} km` : ''}
                      <span className="block text-slate-500">{h.services}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {data.find((v) => v.id === sel)?.next_service_date && (
              <p className="mt-2 text-sm">
                Próximo mantenimiento: {date(data.find((v) => v.id === sel)!.next_service_date)}
              </p>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
