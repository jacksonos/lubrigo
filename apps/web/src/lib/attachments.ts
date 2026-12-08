// Offline photo pipeline: blobs live in IndexedDB until uploaded with a presigned URL.
// The command only carries the object key (offline-sync-design, "Archivos offline").
import { db } from './db.ts';
import { api } from './http.ts';
import { sessionStore } from './session.ts';

const DB = 'lf-attachments';
const STORE = 'blobs';

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await idb();
  return new Promise((resolve, reject) => {
    const r = fn(d.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export const putBlob = (key: string, blob: Blob) => tx('readwrite', (s) => s.put(blob, key));
export const getBlob = (key: string) => tx<Blob | undefined>('readonly', (s) => s.get(key));
const delBlob = (key: string) => tx('readwrite', (s) => s.delete(key));

/** Downscales camera photos to keep uploads small on mobile data. */
export async function compressImage(file: Blob, maxSide = 1600, quality = 0.8): Promise<Blob> {
  if (!file.type.startsWith('image/') || typeof createImageBitmap === 'undefined') return file;
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return canvas.convertToBlob({ type: 'image/jpeg', quality });
}

export function objectKey(kind: string, orderId: string, id: string, ext = 'jpg'): string {
  const tenantId = sessionStore.get().session!.tenant.id;
  return `t/${tenantId}/orders/${orderId}/${kind}-${id}.${ext}`;
}

/** Stores the blob locally and queues it for upload. */
export async function queueUpload(key: string, blob: Blob) {
  await putBlob(key, blob);
  await db.execute('INSERT INTO pending_upload (id, object_key, content_type, created_at) VALUES (uuid(), ?, ?, ?)', [
    key,
    blob.type || 'image/jpeg',
    new Date().toISOString(),
  ]);
  void drainUploads();
}

let draining = false;
export async function drainUploads() {
  if (draining || !navigator.onLine) return;
  draining = true;
  try {
    const rows = await db.getAll<{ id: string; object_key: string; content_type: string }>(
      'SELECT id, object_key, content_type FROM pending_upload ORDER BY created_at',
    );
    for (const r of rows) {
      const blob = await getBlob(r.object_key);
      if (blob) {
        const { url } = await api<{ url: string }>('/api/files/presign', {
          body: { key: r.object_key, contentType: r.content_type },
          branch: false,
        });
        const res = await fetch(url, {
          method: 'PUT',
          body: blob,
          headers: { 'content-type': r.content_type },
          signal: AbortSignal.timeout(60_000),
        });
        if (!res.ok) throw new Error(`upload ${res.status}`);
      }
      await db.execute('DELETE FROM pending_upload WHERE id = ?', [r.id]);
      // Keep the local copy a while for fast display; it is small after compression.
    }
  } catch {
    /* retried on the next tick */
  } finally {
    draining = false;
  }
}

setInterval(() => void drainUploads(), 20_000);
window.addEventListener('online', () => void drainUploads());

/** URL to display a photo: local blob if present, else a presigned GET. */
export async function photoUrl(key: string): Promise<string | null> {
  const blob = await getBlob(key).catch(() => undefined);
  if (blob) return URL.createObjectURL(blob);
  try {
    return (await api<{ url: string }>(`/api/files/url?key=${encodeURIComponent(key)}`, { branch: false })).url;
  } catch {
    return null;
  }
}

export { delBlob };
