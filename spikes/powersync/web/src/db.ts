import {
  PowerSyncDatabase, UpdateType, WASQLiteVFS,
  type Authenticator, type MutationUploader,
} from '@powersync/web';
import { AppSchema } from './schema';
import { API_URL, POWERSYNC_URL, device } from './device';

export const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: {
    dbFilename: `spike-${device.deviceId}.db`,
    // Recommended by PowerSync for Safari (S7).
    vfs: WASQLiteVFS.OPFSCoopSyncVFS,
  },
  // ?multitab=0 syncs from this tab instead of a shared worker (debugging aid).
  ...(new URLSearchParams(location.search).get('multitab') === '0' ? { flags: { enableMultiTabs: false } } : {}),
});

let cachedToken: string | null = null;

// A half-open connection can leave fetch pending forever and stall the upload queue.
const REQUEST_TIMEOUT_MS = 15_000;

async function token(): Promise<string> {
  if (cachedToken) return cachedToken;
  const res = await fetch(`${API_URL}/dev/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantId: device.tenantId, branchIds: device.branchIds, deviceId: device.deviceId }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`token ${res.status}`);
  cachedToken = ((await res.json()) as { token: string }).token;
  return cachedToken;
}

const authenticator: Authenticator = {
  resolveCredentials: () => token(),
  invalidateCredentials: () => { cachedToken = null; },
};

// Uploads only the commands; the optimistic CRUD on other tables is dropped and
// replaced by server state at the next checkpoint.
const upload: MutationUploader = async ({ database }) => {
  for (;;) {
    const tx = await database.getNextCrudTransaction();
    if (!tx) return;
    const commands = tx.crud
      .filter((e) => e.table === 'command_log' && e.op === UpdateType.PUT)
      .map((e) => {
        const d = e.opData as Record<string, string | number>;
        return {
          id: e.id,
          type: d.type,
          payload: JSON.parse(String(d.payload)),
          tenantId: d.tenant_id,
          branchId: d.branch_id,
          deviceId: d.device_id,
          deviceSeq: Number(d.device_seq),
          clientTs: d.client_ts,
        };
      });
    if (commands.length > 0) {
      const res = await fetch(`${API_URL}/commands`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${await token()}` },
        body: JSON.stringify({ commands }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.status === 401) cachedToken = null;
      // Throwing keeps the transaction queued; the SDK retries later.
      if (!res.ok) throw new Error(`upload ${res.status}`);
    }
    await tx.complete();
  }
};

export async function connect() {
  await db.init();
  await db.connect({ powerSyncEndpoint: POWERSYNC_URL, authenticator, upload });
}
