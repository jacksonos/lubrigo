import { useEffect, useState } from 'react';
import { useQuery } from '@powersync/react';
import { isDelayed, STATUS_LABEL, type OrderStatus } from '@lubriflow/domain';
import { duration, minutesSince } from '../../lib/format.ts';
import { Link } from '../../lib/router.tsx';
import { sessionStore } from '../../lib/session.ts';
import { Badge, Button, Empty, PageHeader, cx } from '../../ui/kit.tsx';

export type BoardOrder = {
  id: string;
  code: string;
  status: OrderStatus;
  status_since: string;
  standard_minutes: number;
  bay_id: string | null;
  plate: string;
  vehicle_type: string;
  make: string | null;
  model: string | null;
  services: string | null;
  operators: string | null;
  pending_extras: number;
};

export const BOARD_SQL = `
  SELECT o.id, o.code, o.status, o.status_since, o.standard_minutes, o.bay_id, v.plate, v.vehicle_type, v.make, v.model,
    (SELECT group_concat(i.description, ', ') FROM service_order_item i WHERE i.order_id = o.id AND i.approval <> 'rejected') AS services,
    (SELECT group_concat(c.full_name, ', ') FROM order_assignment a JOIN collaborator c ON c.id = a.collaborator_id WHERE a.order_id = o.id) AS operators,
    (SELECT count(*) FROM service_order_item i WHERE i.order_id = o.id AND i.approval = 'pending') AS pending_extras
  FROM service_order o JOIN vehicle v ON v.id = o.vehicle_id
  WHERE o.branch_id = ? AND o.status IN ('received', 'queued', 'in_progress', 'quality_check', 'ready')
  ORDER BY o.created_client_ts`;

export const COLUMNS: OrderStatus[] = ['queued', 'in_progress', 'quality_check', 'ready'];

export function useTick(ms = 30_000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export function OrderCard({ o }: { o: BoardOrder }) {
  const mins = minutesSince(o.status_since);
  const late = isDelayed(
    { status: o.status, statusSince: new Date(o.status_since), standardMinutes: o.standard_minutes },
    new Date(),
  );
  return (
    <Link
      to={`/orders/${o.id}`}
      data-testid={`card-${o.plate}`}
      className={cx(
        'block rounded-lg bg-white p-3 shadow-sm ring-1 hover:ring-slate-400',
        late ? 'ring-red-300' : 'ring-slate-200',
      )}
    >
      <div className="flex items-center justify-between">
        <span className="text-lg font-semibold tracking-wider">{o.plate}</span>
        <span className="text-xs text-slate-500">{o.code}</span>
      </div>
      <p className="truncate text-sm text-slate-600">{o.services ?? '—'}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        <Badge tone={late ? 'red' : 'slate'}>{duration(mins)}</Badge>
        {o.operators && <Badge tone="blue">{o.operators}</Badge>}
        {o.pending_extras > 0 && <Badge tone="amber">adicional por aprobar</Badge>}
      </div>
    </Link>
  );
}

export function Board() {
  useTick();
  const branchId = sessionStore.use((s) => s.branchId);
  const [byBay, setByBay] = useState(false);
  const { data } = useQuery<BoardOrder>(BOARD_SQL, [branchId ?? '']);
  const { data: bays } = useQuery<{ id: string; name: string }>(
    'SELECT id, name FROM bay WHERE branch_id = ? AND active = 1 ORDER BY name',
    [branchId ?? ''],
  );
  const received = data.filter((o) => o.status === 'received');

  return (
    <div>
      <PageHeader
        title="Tablero"
        subtitle={`${data.length} vehículos en atención`}
        actions={
          <>
            <Button variant="secondary" onClick={() => setByBay((b) => !b)}>
              {byBay ? 'Ver por estado' : 'Ver por bahía'}
            </Button>
            <Link
              to="/tv"
              className="inline-flex items-center rounded-lg px-4 py-2.5 text-sm font-medium ring-1 ring-slate-300 hover:bg-white"
            >
              Modo TV
            </Link>
            <Link
              to="/reception"
              className="inline-flex items-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white"
            >
              Nueva orden
            </Link>
          </>
        }
      />
      {received.length > 0 && (
        <p className="mb-3 text-sm text-amber-700">{received.length} orden(es) sin check-in completo.</p>
      )}
      {data.length === 0 && <Empty>No hay vehículos en atención.</Empty>}
      {!byBay ? (
        <div className="grid gap-3 md:grid-cols-4" data-testid="board">
          {COLUMNS.map((s) => (
            <section key={s} className="rounded-xl bg-slate-100 p-2" data-testid={`col-${s}`}>
              <h2 className="mb-2 px-1 text-sm font-semibold text-slate-700">
                {STATUS_LABEL[s]} · {data.filter((o) => o.status === s).length}
              </h2>
              <div className="space-y-2">
                {data
                  .filter((o) => o.status === s)
                  .map((o) => (
                    <OrderCard key={o.id} o={o} />
                  ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-3">
          {[...bays, { id: '', name: 'Sin bahía' }].map((b) => {
            const list = data.filter((o) => (o.bay_id ?? '') === b.id && (b.id !== '' || o.status === 'queued'));
            return (
              <section key={b.id || 'none'} className="rounded-xl bg-slate-100 p-2">
                <h2 className="mb-2 px-1 text-sm font-semibold text-slate-700">
                  {b.name} · {list.length}
                </h2>
                <div className="space-y-2">
                  {list.map((o) => (
                    <OrderCard key={o.id} o={o} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
