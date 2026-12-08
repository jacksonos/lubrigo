import { api, NetworkError, refreshSession } from './http.ts';
import { connectSync, disconnectAndClear } from './db.ts';
import { defaultDeviceName, deviceId } from './device.ts';
import { navigate } from './router.tsx';
import { applySession, clearSession, offlineAllowed, sessionStore, type SessionPayload } from './session.ts';

export async function login(email: string, password: string, deviceName = defaultDeviceName()) {
  const p = await api<SessionPayload>('/api/auth/login', {
    body: { email, password, deviceId: deviceId(), deviceName },
    branch: false,
  });
  applySession(p);
  void connectSync();
}

/** App start: refresh online, or continue offline within the allowed window. */
export async function boot() {
  const { session } = sessionStore.get();
  if (session) {
    try {
      const ok = await refreshSession();
      if (!ok) clearSession();
    } catch (e) {
      if (!(e instanceof NetworkError) || !offlineAllowed()) clearSession();
      else sessionStore.set({ online: false });
    }
  }
  sessionStore.set({ booting: false });
  if (sessionStore.get().session) void connectSync();
}

export async function logout() {
  await api('/api/auth/logout', { method: 'POST', branch: false }).catch(() => {});
  await disconnectAndClear().catch(() => {});
  clearSession();
  navigate('/login', true);
}
