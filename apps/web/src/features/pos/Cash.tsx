import { useState } from 'react';
import { useQuery } from '@powersync/react';
import { toCents } from '@lubriflow/domain';
import { dateTime, money } from '../../lib/format.ts';
import { api, errorMessage } from '../../lib/http.ts';
import { deviceId } from '../../lib/device.ts';
import { Link } from '../../lib/router.tsx';
import { sessionStore } from '../../lib/session.ts';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorText,
  Field,
  Input,
  PageHeader,
  Select,
  Table,
  useAction,
} from '../../ui/kit.tsx';
import { METHODS, METHOD_LABEL, registerMovement, type PayMethod } from './actions.ts';

type Sess = { id: string; terminal_id: string; opening_float_cents: number; opened_at: string };
const cents = (v: string) => {
  const n = Number(v.replace(',', '.'));
  return v.trim() === '' || !Number.isFinite(n) ? 0 : toCents(n);
};
const CATEGORIES = ['Gasto menor', 'Retiro', 'Cambio', 'Otro ingreso', 'Otro'];

export function Cash() {
  const branchId = sessionStore.use((s) => s.branchId) ?? '';
  const online = sessionStore.use((s) => s.online);
  const { data: terminals } = useQuery<{ id: string; name: string }>(
    'SELECT id, name FROM terminal WHERE branch_id = ? AND device_id = ? AND active = 1 LIMIT 1',
    [branchId, deviceId()],
  );
  const terminal = terminals[0];
  const { data: sessions } = useQuery<Sess>(
    "SELECT id, terminal_id, opening_float_cents, opened_at FROM cash_session WHERE terminal_id = ? AND status = 'open' LIMIT 1",
    [terminal?.id ?? ''],
  );
  const open = sessions[0];
  const { data: byMethod } = useQuery<{ method: PayMethod; s: number }>(
    'SELECT method, COALESCE(SUM(amount_cents), 0) AS s FROM payment WHERE session_id = ? GROUP BY method',
    [open?.id ?? ''],
  );
  const { data: movements } = useQuery<{
    id: string;
    direction: string;
    category: string;
    amount_cents: number;
    note: string | null;
    client_ts: string;
  }>(
    'SELECT id, direction, category, amount_cents, note, client_ts FROM cash_movement WHERE session_id = ? ORDER BY client_ts DESC',
    [open?.id ?? ''],
  );
  const { data: pending } = useQuery<{ n: number }>("SELECT count(*) AS n FROM command_log WHERE result = 'pending'");
  const { data: closed } = useQuery<{
    id: string;
    opened_at: string;
    closed_at: string | null;
    opening_float_cents: number;
    difference_cents: number | null;
  }>(
    "SELECT id, opened_at, closed_at, opening_float_cents, difference_cents FROM cash_session WHERE branch_id = ? AND status = 'closed' ORDER BY closed_at DESC LIMIT 10",
    [branchId],
  );
  const sums: Record<string, number> = {};
  for (const r of byMethod) sums[r.method] = r.s;
  const movIn = movements.filter((m) => m.direction === 'in').reduce((s, m) => s + m.amount_cents, 0);
  const movOut = movements.filter((m) => m.direction === 'out').reduce((s, m) => s + m.amount_cents, 0);
  const expectedCash = (open?.opening_float_cents ?? 0) + (sums.cash ?? 0) + movIn - movOut;

  const [mov, setMov] = useState({ direction: 'out', category: CATEGORIES[0]!, amount: '', note: '' });
  const addMov = useAction(async () => {
    await registerMovement(
      open!.id,
      mov.direction as 'in' | 'out',
      mov.category,
      cents(mov.amount),
      mov.note.trim() || null,
    );
    setMov({ ...mov, amount: '', note: '' });
  }, errorMessage);
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{
    expected: Record<string, number>;
    counted: Record<string, number>;
    differenceCents: number;
  } | null>(null);
  const close = useAction(async () => {
    const countedCents: Record<string, number> = {};
    for (const m of METHODS) countedCents[m] = cents(counted[m] ?? '');
    setResult(await api(`/api/pos/cash-sessions/${open!.id}/close`, { body: { countedCents } }));
  }, errorMessage);
  const pendingN = pending[0]?.n ?? 0;
  const blocked = !online
    ? 'Cerrar caja requiere conexión.'
    : pendingN > 0
      ? 'Hay comandos pendientes de subir; espera a que se sincronicen.'
      : null;

  if (!terminal)
    return (
      <div className="space-y-4">
        <PageHeader title="Caja" />
        <Empty>
          Este dispositivo no está vinculado a una caja.{' '}
          <Link to="/admin/branch" className="underline">
            Configurar en Sucursal
          </Link>
        </Empty>
      </div>
    );
  return (
    <div className="space-y-4">
      <PageHeader title="Caja" subtitle={terminal.name} />
      {result && (
        <Card title="Cierre registrado">
          <p className="text-sm" data-testid="close-result">
            Diferencia: <span data-testid="close-difference">{money(result.differenceCents)}</span>
          </p>
        </Card>
      )}
      {!open ? (
        <Empty>
          No hay una caja abierta.{' '}
          <Link to="/pos" className="underline">
            Abrir caja en Cobrar
          </Link>
        </Empty>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Resumen" actions={<Badge tone="green">Abierta {dateTime(open.opened_at)}</Badge>}>
            <dl className="space-y-1 text-sm" data-testid="cash-summary">
              <Line l="Fondo de caja" v={money(open.opening_float_cents)} />
              {METHODS.map((m) => (
                <Line key={m} l={`Cobrado ${METHOD_LABEL[m]}`} v={money(sums[m] ?? 0)} />
              ))}
              <Line l="Ingresos manuales" v={money(movIn)} />
              <Line l="Egresos" v={`− ${money(movOut)}`} />
              <div className="flex justify-between border-t pt-2 font-semibold">
                <dt>Efectivo esperado</dt>
                <dd data-testid="expected-cash">{money(expectedCash)}</dd>
              </div>
            </dl>
          </Card>
          <Card title="Movimiento de caja">
            <form
              className="grid gap-2 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                void addMov.run();
              }}
            >
              <Select
                value={mov.direction}
                onChange={(e) => setMov({ ...mov, direction: e.target.value })}
                data-testid="mov-direction"
              >
                <option value="out">Egreso</option>
                <option value="in">Ingreso</option>
              </Select>
              <Select
                value={mov.category}
                onChange={(e) => setMov({ ...mov, category: e.target.value })}
                data-testid="mov-category"
              >
                {CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
              <Input
                placeholder="Monto (S/)"
                inputMode="decimal"
                value={mov.amount}
                onChange={(e) => setMov({ ...mov, amount: e.target.value })}
                data-testid="mov-amount"
              />
              <Input
                placeholder="Nota"
                value={mov.note}
                onChange={(e) => setMov({ ...mov, note: e.target.value })}
                data-testid="mov-note"
              />
              <Button type="submit" disabled={addMov.busy || cents(mov.amount) <= 0} data-testid="mov-add">
                Registrar
              </Button>
            </form>
            <ErrorText error={addMov.error} />
            <ul className="mt-3 space-y-1 text-sm">
              {movements.map((m) => (
                <li key={m.id} className="flex justify-between">
                  <span>
                    {m.direction === 'in' ? '＋' : '−'} {m.category}
                    {m.note ? ` · ${m.note}` : ''}
                  </span>
                  <span>{money(m.amount_cents)}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Cerrar caja (arqueo)" className="lg:col-span-2">
            <div className="grid gap-2 sm:grid-cols-5">
              {METHODS.map((m) => (
                <Field key={m} label={METHOD_LABEL[m]}>
                  <Input
                    inputMode="decimal"
                    placeholder="0.00"
                    value={counted[m] ?? ''}
                    onChange={(e) => setCounted({ ...counted, [m]: e.target.value })}
                    data-testid={`counted-${m}`}
                  />
                </Field>
              ))}
            </div>
            <div className="mt-3 flex items-center gap-3">
              <Button onClick={() => void close.run()} disabled={close.busy || !!blocked} data-testid="cash-close">
                Cerrar caja
              </Button>
              {blocked && (
                <span className="text-sm text-amber-700" data-testid="close-blocked">
                  {blocked}
                </span>
              )}
            </div>
            <div className="mt-2">
              <ErrorText error={close.error} />
            </div>
          </Card>
        </div>
      )}
      <Card title="Cierres recientes">
        {closed.length === 0 ? (
          <Empty>Sin cierres.</Empty>
        ) : (
          <Table head={['Apertura', 'Cierre', 'Fondo', 'Diferencia']}>
            {closed.map((c) => (
              <tr key={c.id}>
                <td className="px-2 py-2">{dateTime(c.opened_at)}</td>
                <td className="px-2 py-2">{dateTime(c.closed_at)}</td>
                <td className="px-2 py-2">{money(c.opening_float_cents)}</td>
                <td className="px-2 py-2">{money(c.difference_cents)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}

function Line({ l, v }: { l: string; v: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-slate-500">{l}</dt>
      <dd>{v}</dd>
    </div>
  );
}
