// Local PowerSync database and connector (ADR-001, offline-sync-design).
import { PowerSyncDatabase, WASQLiteVFS, type Authenticator, type MutationUploader } from '@powersync/web';
import { AppSchema, commandsFromCrud } from '@lubriflow/sync';
import { api } from './http.ts';
import { deviceId } from './device.ts';

export const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: { dbFilename: `lubriflow-${deviceId()}.db`, vfs: WASQLiteVFS.OPFSCoopSyncVFS },
});

let cached: { token: string; endpoint: string } | null = null;

async function credentials() {
  cached ??= await api<{ token: string; endpoint: string }>('/api/auth/powersync-token', {
    method: 'POST',
    branch: false,
  });
  return cached;
}

const authenticator: Authenticator = {
  resolveCredentials: async () => (await credentials()).token,
  invalidateCredentials: () => {
    cached = null;
  },
};

type Results = { results: { id: string; result: string }[] };

// Uploads only command rows in batches; a rejection is a 200 result (never retried forever).
const upload: MutationUploader = async ({ database }) => {
  for (;;) {
    const batch = await database.getCrudBatch(100);
    if (!batch) return;
    const commands = commandsFromCrud(batch.crud);
    if (commands.length > 0) await api<Results>('/api/sync/commands', { body: { commands }, branch: false });
    await batch.complete();
  }
};

let connected = false;

export async function connectSync() {
  if (connected) return;
  connected = true;
  await db.init();
  const { endpoint } = await credentials().catch(() => ({ endpoint: '' }));
  await db.connect({
    powerSyncEndpoint: endpoint || (import.meta.env.VITE_POWERSYNC_URL ?? 'http://localhost:18090'),
    authenticator,
    upload,
  });
}

/** On logout the local data is wiped (shared devices must not keep another user's data). */
export async function disconnectAndClear() {
  connected = false;
  cached = null;
  await db.disconnectAndClear();
}

// Dev/E2E inspection hook.
if (import.meta.env.DEV) (window as unknown as { __lfdb: typeof db }).__lfdb = db;
