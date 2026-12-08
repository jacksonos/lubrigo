// Route registry, separate from routes.tsx so feature modules can register without import cycles.
import type { ComponentType } from 'react';
import type { Capability } from '@lubriflow/domain';
import { registerNav, type NavItem } from './ui/Layout.tsx';

export type RouteDef = { path: string; component: ComponentType<{ params: Record<string, string> }>; cap?: Capability };

export const ROUTES: RouteDef[] = [];
export const PUBLIC_ROUTES: { path: string; component: ComponentType<{ params: Record<string, string> }> }[] = [];

export function registerModule(routes: RouteDef[], nav: NavItem[] = []) {
  ROUTES.push(...routes);
  registerNav(nav);
}

/** Pages outside the session (customer tracking /t/:token). */
export function registerPublic(path: string, component: ComponentType<{ params: Record<string, string> }>) {
  PUBLIC_ROUTES.push({ path, component });
}
