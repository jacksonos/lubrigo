// Registration order: home, feature modules (modules.ts), then admin last in the nav.
import { registerModule } from './registry.ts';
import { Home } from './pages/Home.tsx';
import { Team } from './pages/admin/Team.tsx';
import { Operators } from './pages/admin/Operators.tsx';
import { Devices } from './pages/admin/Devices.tsx';
import { BranchSetup } from './pages/admin/BranchSetup.tsx';
import { Settings } from './pages/admin/Settings.tsx';
import './modules.ts';

export { ROUTES, PUBLIC_ROUTES } from './registry.ts';

registerModule([{ path: '/', component: Home }]);
registerModule(
  [
    { path: '/admin/team', component: Team, cap: 'users.manage' },
    { path: '/admin/operators', component: Operators, cap: 'collaborators.manage' },
    { path: '/admin/devices', component: Devices, cap: 'users.manage' },
    { path: '/admin/branch', component: BranchSetup, cap: 'branch.manage' },
    { path: '/admin/settings', component: Settings, cap: 'tenant.configure' },
  ],
  [
    { to: '/admin/operators', label: 'Operarios', cap: 'collaborators.manage' },
    { to: '/admin/team', label: 'Equipo', cap: 'users.manage' },
    { to: '/admin/devices', label: 'Dispositivos', cap: 'users.manage' },
    { to: '/admin/branch', label: 'Sucursal', cap: 'branch.manage' },
    { to: '/admin/settings', label: 'Configuración', cap: 'tenant.configure' },
  ],
);
