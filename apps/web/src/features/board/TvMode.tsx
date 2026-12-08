import { useQuery } from '@powersync/react';
import { maskPlate, STATUS_LABEL } from '@lubriflow/domain';
import { navigate } from '../../lib/router.tsx';
import { sessionStore } from '../../lib/session.ts';
import { BOARD_SQL, useTick, type BoardOrder } from './Board.tsx';

/** Waiting-room screen: masked plates (RN-018), large type, works offline from the local DB. */
export function TvMode() {
  useTick(15_000);
  const branchId = sessionStore.use((s) => s.branchId);
  const session = sessionStore.use((s) => s.session);
  const { data } = useQuery<BoardOrder>(BOARD_SQL, [branchId ?? '']);
  const cols = [
    { title: 'En espera', statuses: ['received', 'queued'] },
    { title: 'En atención', statuses: ['in_progress', 'quality_check'] },
    { title: 'Listos para recoger', statuses: ['ready'] },
  ];
  return (
    <div className="min-h-full bg-slate-950 p-6 text-white" onDoubleClick={() => navigate('/board')}>
      <header className="mb-6 flex items-baseline justify-between">
        <h1 className="text-3xl font-semibold">{session?.tenant.name}</h1>
        <span className="text-2xl tabular-nums text-slate-400">
          {new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}
        </span>
      </header>
      <div className="grid gap-6 md:grid-cols-3">
        {cols.map((c) => (
          <section key={c.title}>
            <h2 className="mb-3 text-xl text-brand-500">{c.title}</h2>
            <ul className="space-y-3">
              {data
                .filter((o) => c.statuses.includes(o.status))
                .map((o) => (
                  <li key={o.id} className="rounded-xl bg-slate-900 p-4" data-testid="tv-card">
                    <p className="text-4xl font-bold tracking-widest">{maskPlate(o.plate)}</p>
                    <p className="text-slate-400">{STATUS_LABEL[o.status]}</p>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="mt-8 text-center text-xs text-slate-600">Doble toque para salir</p>
    </div>
  );
}
