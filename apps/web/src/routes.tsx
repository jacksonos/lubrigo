// Route registry: each module registers its pages and nav entries.
import type { ComponentType } from 'react';
import type { Capability } from '@lubriflow/domain';
import { registerNav, type NavItem } from './ui/Layout.tsx';
import { Home } from './pages/Home.tsx';
import { Team } from './pages/admin/Team.tsx';
import { Operators } from './pages/admin/Operators.tsx';
import { Devices } from './pages/admin/Devices.tsx';
import { BranchSetup } from './pages/admin/BranchSetup.tsx';
import { Settings } from './pages/admin/Settings.tsx';

export type RouteDef = { path: string; component: ComponentType<{ params: Record<string, string> }>; cap?: Capability };

export const ROUTES: RouteDef[] = [];

/** Pages outside the session (customer tracking /t/:token, TV mode /tv/:token). */
export const PUBLIC_ROUTES: { path: string; component: ComponentType<{ params: Record<string, string> }> }[] = [];
export function registerPublic(path: string, component: ComponentType<{ params: Record<string, string> }>) {
  PUBLIC_ROUTES.push({ path, component });
}

export function registerModule(routes: RouteDef[], nav: NavItem[] = []) {
  ROUTES.push(...routes);
  registerNav(nav);
}

registerModule([{ path: '/', component: Home }]);

// Modules (F1+) register here, before admin so admin stays last in the nav.
import './modules.ts';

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
