// Public tracking page for the vehicle owner (M-05). No login, no personal data.
import { useCallback, useEffect, useState } from 'react';
import { formatPEN } from '@lubriflow/domain';

type Snap = {
  code: string;
  status: string;
  statusLabel: string;
  plate: string;
  vehicle: string;
  business: string;
  branch: string;
  etaMinutes: number | null;
  items: { id: string; description: string; qty: number; unitPriceCents: number; isExtra: boolean; approval: string }[];
  totalCents: number;
  photos: { kind: string; url: string }[];
  readyAt: string | null;
  deliveredAt: string | null;
};

const STEPS = [
  { key: 'queued', label: 'Recibido' },
  { key: 'in_progress', label: 'En atención' },
  { key: 'quality_check', label: 'Control de calidad' },
  { key: 'ready', label: 'Listo' },
  { key: 'delivered', label: 'Entregado' },
];

export function Tracking({ params }: { params: Record<string, string> }) {
  const token = params.token!;
  const [snap, setSnap] = useState<Snap | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/public/track/${token}`, { signal: AbortSignal.timeout(15_000) });
      if (res.status === 404) return setState('missing');
      if (!res.ok) return setState('error');
      setSnap((await res.json()) as Snap);
      setState('ok');
    } catch {
      setState((s) => (s === 'ok' ? s : 'error'));
    }
  }, [token]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    let poll: ReturnType<typeof setInterval> | null = null;
    const es = new EventSource(`/api/public/track/${token}/events`);
    es.addEventListener('changed', () => void load());
    es.addEventListener('poll', (e) => {
      es.close();
      poll = setInterval(() => void load(), Number((e as MessageEvent).data) || 15_000);
    });
    es.onerror = () => {
      es.close();
      poll ??= setInterval(() => void load(), 15_000);
    };
    return () => {
      clearTimeout(first);
      es.close();
      if (poll) clearInterval(poll);
    };
  }, [token, load]);

  const decide = async (itemId: string, decision: 'approved' | 'rejected') => {
    setBusy(true);
    try {
      const res = await fetch(`/api/public/track/${token}/extras/${itemId}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ decision }),
      });
      if (res.ok) setSnap((await res.json()) as Snap);
    } finally {
      setBusy(false);
    }
  };

  if (state === 'loading') return <Center>Cargando…</Center>;
  if (state === 'missing') return <Center>Este enlace no existe o ya expiró.</Center>;
  if (!snap) return <Center>No pudimos cargar el estado. Revisa tu conexión.</Center>;
  const idx = Math.max(
    0,
    STEPS.findIndex((s) => s.key === (snap.status === 'received' ? 'queued' : snap.status)),
  );
  const pending = snap.items.filter((i) => i.isExtra && i.approval === 'pending');

  return (
    <div className="min-h-full bg-slate-50">
      <header className="bg-slate-900 px-4 py-5 text-white">
        <p className="text-sm text-slate-400">
          {snap.business} · {snap.branch}
        </p>
        <h1 className="text-3xl font-bold tracking-widest" data-testid="track-plate">
          {snap.plate}
        </h1>
        <p className="text-sm text-slate-300">
          {snap.vehicle} · {snap.code}
        </p>
      </header>
      <main className="mx-auto max-w-lg space-y-4 p-4">
        <section className="rounded-xl bg-white p-4 shadow-sm">
          <p className="text-sm text-slate-500">Estado</p>
          <p className="text-2xl font-semibold" data-testid="track-status">
            {snap.statusLabel}
          </p>
          {snap.etaMinutes !== null && snap.status !== 'ready' && (
            <p className="text-sm text-slate-600">Tiempo estimado: {snap.etaMinutes} min</p>
          )}
          <ol className="mt-4 flex gap-1">
            {STEPS.map((s, i) => (
              <li
                key={s.key}
                className={`h-2 flex-1 rounded ${i <= idx ? 'bg-emerald-500' : 'bg-slate-200'}`}
                title={s.label}
              />
            ))}
          </ol>
        </section>
        {pending.length > 0 && (
          <section className="rounded-xl bg-amber-50 p-4 ring-1 ring-amber-200" data-testid="track-extras">
            <h2 className="font-semibold">El taller recomienda</h2>
            {pending.map((i) => (
              <div key={i.id} className="mt-3 flex items-center justify-between gap-2">
                <span>
                  {i.description} · {formatPEN(Math.round(i.unitPriceCents * i.qty))}
                </span>
                <span className="flex gap-2">
                  <button
                    disabled={busy}
                    onClick={() => decide(i.id, 'approved')}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm text-white"
                    data-testid="track-approve"
                  >
                    Aprobar
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => decide(i.id, 'rejected')}
                    className="rounded-lg bg-white px-3 py-1.5 text-sm ring-1 ring-slate-300"
                  >
                    No, gracias
                  </button>
                </span>
              </div>
            ))}
          </section>
        )}
        <section className="rounded-xl bg-white p-4 shadow-sm">
          <h2 className="mb-2 font-semibold">Detalle</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {snap.items
              .filter((i) => i.approval !== 'rejected')
              .map((i) => (
                <li key={i.id} className="flex justify-between py-1.5">
                  <span>
                    {i.description}
                    {i.approval === 'pending' ? ' (por aprobar)' : ''}
                  </span>
                  <span>{formatPEN(Math.round(i.unitPriceCents * i.qty))}</span>
                </li>
              ))}
          </ul>
          <p className="mt-2 text-right font-semibold">Total: {formatPEN(snap.totalCents)}</p>
        </section>
        {snap.photos.length > 0 && (
          <section className="grid grid-cols-3 gap-2">
            {snap.photos.map((p, i) => (
              <img key={i} src={p.url} alt={p.kind} className="aspect-square rounded-lg object-cover" />
            ))}
          </section>
        )}
      </main>
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-full items-center justify-center p-6 text-center text-slate-600">{children}</div>;
}
