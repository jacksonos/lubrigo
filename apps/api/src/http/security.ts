// Every non-public route declares a capability (or `authenticated`); test/routes.test.ts
// scans the app and fails if a route has no security marker.
import { can, type Capability, type Role } from '@lubriflow/domain';
import { verifyAccess } from '../auth/tokens.ts';
import type { Mw } from './context.ts';
import { httpError } from './errors.ts';

export const SECURITY = Symbol.for('lubriflow.security');
type Marked = Mw & { [SECURITY]?: string };

function mark(mw: Mw, label: string): Mw {
  (mw as Marked)[SECURITY] = label;
  return mw;
}

export function securityOf(fn: unknown): string | undefined {
  return (fn as Marked)?.[SECURITY];
}

/** Explicitly public route (login, JWKS, public tracking...). */
export function isPublic(): Mw {
  return mark(async (_c, next) => next(), 'public');
}

type Scope = 'branch' | 'tenant';

/**
 * Authenticates the bearer token and checks the capability.
 * scope 'branch': the role in the branch given by `x-branch-id` must have the capability.
 * scope 'tenant': any of the user's branch roles must have it.
 */
export function requireCap(cap: Capability | 'authenticated', scope: Scope = 'branch'): Mw {
  return mark(
    async (c, next) => {
      const header = c.req.header('authorization');
      const claims = header?.startsWith('Bearer ') ? await verifyAccess(header.slice(7)) : null;
      if (!claims) httpError(401, 'UNAUTHENTICATED');
      const branchId = c.req.header('x-branch-id') ?? null;
      const role: Role | null = branchId ? (claims.roles[branchId] ?? null) : null;
      if (cap !== 'authenticated') {
        const ok =
          scope === 'tenant' ? Object.values(claims.roles).some((r) => can(r, cap)) : role !== null && can(role, cap);
        if (!ok) httpError(403, 'FORBIDDEN', `missing capability ${cap}`);
      }
      c.set('auth', { ...claims, branchId, role });
      await next();
    },
    cap === 'authenticated' ? 'authenticated' : `${cap}@${scope}`,
  );
}

export function bestRole(roles: Record<string, Role>): Role | null {
  const order: Role[] = ['OWN', 'MGR', 'CSH', 'OPR'];
  return order.find((r) => Object.values(roles).includes(r)) ?? null;
}
