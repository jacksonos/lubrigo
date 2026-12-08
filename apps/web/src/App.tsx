import { PowerSyncContext } from '@powersync/react';
import { can } from '@lubriflow/domain';
import { db } from './lib/db.ts';
import { match, navigate, usePath } from './lib/router.tsx';
import { currentRole, sessionStore } from './lib/session.ts';
import { PUBLIC_ROUTES, ROUTES } from './routes.tsx';
import { Layout } from './ui/Layout.tsx';
import { Login } from './pages/Login.tsx';
import { SelectBranch } from './pages/SelectBranch.tsx';
import { Empty } from './ui/kit.tsx';
import { TvMode } from './features/board/TvMode.tsx';

export function App() {
  const path = usePath();
  const booting = sessionStore.use((s) => s.booting);
  const session = sessionStore.use((s) => s.session);
  const branchId = sessionStore.use((s) => s.branchId);

  if (booting) return <div className="flex h-full items-center justify-center text-slate-500">Cargando…</div>;
  if (path.startsWith('/t/')) return <PublicRoute path={path} />;
  if (!session) {
    if (path !== '/login') queueMicrotask(() => navigate('/login', true));
    return <Login />;
  }
  return (
    <PowerSyncContext.Provider value={db}>
      {!branchId || path === '/select-branch' ? (
        <SelectBranch />
      ) : path === '/tv' ? (
        <TvMode />
      ) : (
        <Layout>
          <Routed path={path} />
        </Layout>
      )}
    </PowerSyncContext.Provider>
  );
}

function Routed({ path }: { path: string }) {
  const role = currentRole();
  for (const r of ROUTES) {
    const params = match(r.path, path);
    if (!params) continue;
    if (r.cap && !(role && can(role, r.cap))) return <Empty>No tienes permiso para ver esta sección.</Empty>;
    const C = r.component;
    return <C params={params} />;
  }
  return <Empty>Página no encontrada.</Empty>;
}

function PublicRoute({ path }: { path: string }) {
  for (const r of PUBLIC_ROUTES) {
    const params = match(r.path, path);
    if (params) {
      const C = r.component;
      return <C params={params} />;
    }
  }
  return <Empty>Página no encontrada.</Empty>;
}
