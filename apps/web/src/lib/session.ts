import type { Role } from '@lubriflow/domain';
import { createStore } from './store.ts';

export type SessionPayload = {
  accessToken: string;
  user: { id: string; email: string; fullName: string };
  tenant: { id: string; name: string; settings: Record<string, unknown> };
  roles: Record<string, Role>;
  branches: { id: string; name: string }[];
  device: { id: string; kind: string; branchId: string } | null;
};

export type Actor = { id: string; kind: 'user' | 'collaborator'; name: string; role: Role };

type State = {
  session: Omit<SessionPayload, 'accessToken'> | null;
  accessToken: string | null;
  lastOnlineAt: number;
  branchId: string | null;
  operator: Actor | null; // PIN-identified operator on shared devices
  online: boolean;
  booting: boolean;
};

const KEY = 'lf.session';

function load(): Pick<State, 'session' | 'lastOnlineAt' | 'branchId'> {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* corrupted: ignore */
  }
  return { session: null, lastOnlineAt: 0, branchId: null };
}

export const sessionStore = createStore<State>({
  ...load(),
  accessToken: null,
  operator: null,
  online: navigator.onLine,
  booting: true,
});

sessionStore.subscribe(() => {
  const { session, lastOnlineAt, branchId } = sessionStore.get();
  localStorage.setItem(KEY, JSON.stringify({ session, lastOnlineAt, branchId }));
});

window.addEventListener('online', () => sessionStore.set({ online: true }));
window.addEventListener('offline', () => sessionStore.set({ online: false }));

export function applySession(p: SessionPayload) {
  const { accessToken, ...session } = p;
  const current = sessionStore.get().branchId;
  const branchId = current && p.roles[current] ? current : p.branches.length === 1 ? p.branches[0]!.id : null;
  sessionStore.set({ session, accessToken, lastOnlineAt: Date.now(), branchId, online: true });
}

export function clearSession() {
  sessionStore.set({ session: null, accessToken: null, branchId: null, operator: null, lastOnlineAt: 0 });
}

/** Offline use is allowed for a limited time since the last online authentication (supuesto OQ-007). */
export function offlineAllowed(): boolean {
  const { session, lastOnlineAt } = sessionStore.get();
  if (!session) return false;
  const hours = Number(session.tenant.settings?.offlineMaxHours ?? 72);
  return Date.now() - lastOnlineAt < hours * 3600_000;
}

export function currentRole(): Role | null {
  const { session, branchId } = sessionStore.get();
  return session && branchId ? (session.roles[branchId] ?? null) : null;
}

export function isSharedDevice(): boolean {
  return sessionStore.get().session?.device?.kind === 'shared';
}

/** Who performs actions: the identified operator on shared devices, else the logged-in user. */
export function currentActor(): Actor | null {
  const { session, operator } = sessionStore.get();
  if (!session) return null;
  if (operator) return operator;
  const role = currentRole();
  return role ? { id: session.user.id, kind: 'user', name: session.user.fullName, role } : null;
}
