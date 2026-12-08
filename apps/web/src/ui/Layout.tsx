import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useStatus } from '@powersync/react';
import { can, type Capability } from '@lubriflow/domain';
import { releaseOperator } from '../lib/actor.ts';
import { Link, navigate, usePath } from '../lib/router.tsx';
import { currentRole, isSharedDevice, sessionStore } from '../lib/session.ts';
import { logout } from '../lib/auth.ts';
import { OperatorPicker } from './OperatorPicker.tsx';
import { cx } from './kit.tsx';

export type NavItem = { to: string; label: string; cap?: Capability; match?: string };

export const NAV: NavItem[] = [{ to: '/', label: 'Inicio' }];
export function registerNav(items: NavItem[]) {
  for (const i of items) if (!NAV.some((n) => n.to === i.to)) NAV.push(i);
}

function SyncBadge() {
  const status = useStatus();
  const online = sessionStore.use((s) => s.online);
  const { data } = useQuery<{ n: number }>("SELECT count(*) AS n FROM command_log WHERE result = 'pending'");
  const pending = data[0]?.n ?? 0;
  const connected = online && status.connected;
  return (
    <div className="flex items-center gap-2 text-xs" data-testid="sync-status">
      <span className={cx('h-2 w-2 rounded-full', connected ? 'bg-emerald-500' : 'bg-amber-500')} />
      <span data-testid="connection">{connected ? 'En línea' : 'Sin conexión'}</span>
      {pending > 0 && (
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800" data-testid="pending-commands">
          {pending} por subir
        </span>
      )}
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const path = usePath();
  const session = sessionStore.use((s) => s.session);
  const branchId = sessionStore.use((s) => s.branchId);
  const operator = sessionStore.use((s) => s.operator);
  const [picker, setPicker] = useState(false);
  const [menu, setMenu] = useState(false);
  const role = currentRole();
  const shared = isSharedDevice();
  const branch = session?.branches.find((b) => b.id === branchId);
  const items = NAV.filter((n) => !n.cap || (role && can(role, n.cap)));

  // Shared tablets forget the operator after 10 idle minutes.
  useEffect(() => {
    if (!operator) return;
    let t = setTimeout(releaseOperator, 10 * 60_000);
    const reset = () => {
      clearTimeout(t);
      t = setTimeout(releaseOperator, 10 * 60_000);
    };
    window.addEventListener('pointerdown', reset);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointerdown', reset);
    };
  }, [operator]);

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-30 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5">
          <button
            className="rounded p-1 hover:bg-slate-800 md:hidden"
            aria-label="Menú"
            onClick={() => setMenu((m) => !m)}
          >
            ☰
          </button>
          <Link to="/" className="font-semibold tracking-tight">
            LubriFlow
          </Link>
          <span className="hidden truncate text-sm text-slate-300 sm:inline">{session?.tenant.name}</span>
          {session && session.branches.length > 1 ? (
            <button
              className="rounded bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700"
              onClick={() => navigate('/select-branch')}
              data-testid="branch-switch"
            >
              {branch?.name ?? 'Elegir sucursal'} ▾
            </button>
          ) : (
            <span className="rounded bg-slate-800 px-2 py-1 text-xs">{branch?.name}</span>
          )}
          <div className="ml-auto flex items-center gap-3">
            <SyncBadge />
            {shared &&
              (operator ? (
                <button
                  onClick={releaseOperator}
                  className="rounded bg-brand-500 px-2 py-1 text-xs font-medium text-slate-900"
                  data-testid="operator-badge"
                >
                  {operator.name} · salir
                </button>
              ) : (
                <button
                  onClick={() => setPicker(true)}
                  className="rounded bg-slate-700 px-2 py-1 text-xs"
                  data-testid="identify"
                >
                  Identificarse
                </button>
              ))}
            <button onClick={logout} className="text-xs text-slate-300 hover:text-white" data-testid="logout">
              Salir
            </button>
          </div>
        </div>
        <nav
          className={cx('mx-auto max-w-6xl gap-1 overflow-x-auto px-2 pb-2 md:flex', menu ? 'flex flex-col' : 'hidden')}
        >
          {items.map((n) => {
            const active = n.to === '/' ? path === '/' : path.startsWith(n.match ?? n.to);
            return (
              <Link
                key={n.to}
                to={n.to}
                onClick={() => setMenu(false)}
                className={cx(
                  'whitespace-nowrap rounded-md px-3 py-1.5 text-sm',
                  active ? 'bg-white text-slate-900' : 'text-slate-300 hover:bg-slate-800',
                )}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 p-4">{children}</main>
      <OperatorPicker open={picker} onClose={() => setPicker(false)} />
    </div>
  );
}
