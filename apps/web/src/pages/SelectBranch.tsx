import { navigate } from '../lib/router.tsx';
import { sessionStore } from '../lib/session.ts';
import { PageHeader } from '../ui/kit.tsx';

export function SelectBranch() {
  const session = sessionStore.use((s) => s.session);
  if (!session) return null;
  return (
    <div className="mx-auto max-w-md p-4">
      <PageHeader title="Elige la sucursal" subtitle={session.tenant.name} />
      <div className="space-y-2">
        {session.branches.map((b) => (
          <button
            key={b.id}
            data-testid={`branch-${b.name}`}
            onClick={() => {
              sessionStore.set({ branchId: b.id, operator: null });
              navigate('/', true);
            }}
            className="flex w-full items-center justify-between rounded-xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200 hover:ring-slate-400"
          >
            <span className="font-medium">{b.name}</span>
            <span className="text-xs text-slate-500">{session.roles[b.id]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
