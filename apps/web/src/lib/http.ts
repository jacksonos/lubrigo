// API client: bearer token in memory, single-flight refresh on 401, and a timeout on every
// request so a half-open connection never hangs the app (spike H3).
import { applySession, clearSession, sessionStore, type SessionPayload } from './session.ts';

const TIMEOUT_MS = 15_000;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message?: string) {
    super(message ?? code);
    this.status = status;
    this.code = code;
  }
}

export class NetworkError extends Error {}

let refreshing: Promise<boolean> | null = null;

export async function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) {
        applySession((await res.json()) as SessionPayload);
        return true;
      }
      if (res.status === 401 || res.status === 403) clearSession();
      return false;
    } catch {
      throw new NetworkError('offline');
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

type Opts = { method?: string; body?: unknown; branch?: boolean };

export async function api<T = unknown>(path: string, opts: Opts = {}, retried = false): Promise<T> {
  const { accessToken, branchId } = sessionStore.get();
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  if (opts.branch !== false && branchId) headers['x-branch-id'] = branchId;
  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      credentials: 'include',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    sessionStore.set({ online: false });
    throw new NetworkError('No hay conexión con el servidor');
  }
  sessionStore.set({ online: true });
  if (res.status === 401 && !retried && !path.startsWith('/api/auth/')) {
    if (await refreshSession()) return api<T>(path, opts, true);
  }
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    throw new ApiError(res.status, err.error ?? 'ERROR', err.message);
  }
  return (await res.json()) as T;
}

export function errorMessage(e: unknown): string {
  if (e instanceof NetworkError) return 'Sin conexión. Esta acción necesita internet.';
  if (e instanceof ApiError) return MESSAGES[e.code] ?? e.message;
  return 'Ocurrió un error inesperado';
}

const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'Email o contraseña incorrectos',
  TOO_MANY_ATTEMPTS: 'Demasiados intentos. Espera unos minutos.',
  ACCOUNT_DISABLED: 'La cuenta está desactivada',
  DEVICE_REVOKED: 'Este dispositivo fue revocado. Pide al encargado que lo habilite.',
  NO_BRANCH_ACCESS: 'Tu usuario no tiene sucursales asignadas',
  PRIVILEGE_ESCALATION: 'No puedes otorgar un rol superior al tuyo',
  LAST_OWNER: 'El negocio debe conservar al menos un dueño activo',
  EMAIL_TAKEN: 'Ese email ya está registrado',
  PLAN_LIMIT: 'Llegaste al límite de sucursales de tu plan',
  FORBIDDEN: 'No tienes permiso para esta acción',
};
