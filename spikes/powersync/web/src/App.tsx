import { useEffect, useState } from 'react';
import { useQuery, useStatus } from '@powersync/react';
import { nextStatuses, type OrderStatus } from '../../shared/domain';
import { changeStatus, createOrder } from './commands';
import { db } from './db';
import { device } from './device';

type Order = { id: string; plate: string; status: OrderStatus; branch_id: string };
type Cmd = { id: string; type: string; result: string; reject_code: string | null; device_seq: number };

function usePendingUploads() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(async () => setN((await db.getUploadQueueStats()).count), 300);
    return () => clearInterval(t);
  }, []);
  return n;
}

export function App() {
  const status = useStatus();
  const pending = usePendingUploads();
  const [plate, setPlate] = useState('');
  const { data: orders } = useQuery<Order>('SELECT id, plate, status, branch_id FROM service_order ORDER BY created_at');
  const { data: commands } = useQuery<Cmd>(
    'SELECT id, type, result, reject_code, device_seq FROM command_log ORDER BY device_seq DESC LIMIT 20',
  );
  const rejected = commands.filter((c) => c.result === 'rejected');
  const { data: pendingCmds } = useQuery<{ n: number }>(
    "SELECT count(*) AS n FROM command_log WHERE result = 'pending'",
  );

  return (
    <main style={{ fontFamily: 'system-ui', padding: 16, maxWidth: 760 }}>
      <h1 style={{ fontSize: 20 }}>Spike PowerSync · {device.deviceId} · sucursal {device.branchLabel}</h1>
      <p>
        <span data-testid="connected">{status.connected ? 'online' : 'offline'}</span> ·{' '}
        <span data-testid="synced">{status.hasSynced ? 'synced' : 'not-synced'}</span> · ops CRUD en cola:{' '}
        <span data-testid="pending">{pending}</span> · comandos pendientes:{' '}
        <span data-testid="pending-cmds">{pendingCmds[0]?.n ?? 0}</span>
      </p>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (plate.trim()) await createOrder(plate);
          setPlate('');
        }}
      >
        <input data-testid="plate" value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="Placa" />
        <button data-testid="create">Crear OS</button>
      </form>

      <h2 style={{ fontSize: 16 }}>Órdenes ({orders.length})</h2>
      <table data-testid="orders">
        <tbody>
          {orders.map((o) => (
            <tr key={o.id} data-testid={`order-${o.plate}`}>
              <td>{o.plate}</td>
              <td data-testid={`status-${o.plate}`}>{o.status}</td>
              <td>
                {nextStatuses(o.status).map((to) => (
                  <button key={to} data-testid={`to-${to}-${o.plate}`} onClick={() => changeStatus(o.id, o.status, to)}>
                    {to}
                  </button>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 style={{ fontSize: 16 }}>Comandos rechazados ({rejected.length})</h2>
      <ul data-testid="rejected">
        {rejected.map((c) => (
          <li key={c.id} data-testid={`rejected-${c.reject_code}`}>
            #{c.device_seq} {c.type}: {c.reject_code}
          </li>
        ))}
      </ul>

      <h2 style={{ fontSize: 16 }}>Últimos comandos</h2>
      <ul data-testid="commands">
        {commands.map((c) => (
          <li key={c.id}>#{c.device_seq} {c.type}: <span data-testid="cmd-result">{c.result}</span></li>
        ))}
      </ul>
    </main>
  );
}
