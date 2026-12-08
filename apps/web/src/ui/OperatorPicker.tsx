import { useState } from 'react';
import { useQuery } from '@powersync/react';
import { identifyOperator } from '../lib/actor.ts';
import { sessionStore } from '../lib/session.ts';
import { Button, ErrorText, Modal } from './kit.tsx';

type Col = { id: string; full_name: string; role: string; pin_hash: string | null };

/** Shared-tablet operator identification by name + PIN (RN-041), works offline. */
export function OperatorPicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const branchId = sessionStore.use((s) => s.branchId);
  const { data: cols } = useQuery<Col>(
    'SELECT id, full_name, role, pin_hash FROM collaborator WHERE branch_id = ? AND active = 1 ORDER BY full_name',
    [branchId ?? ''],
  );
  const [selected, setSelected] = useState<Col | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setSelected(null);
    setPin('');
    setError(null);
    onClose();
  };

  const submit = async (value: string) => {
    if (!selected) return;
    setBusy(true);
    const r = await identifyOperator(selected.id, value);
    setBusy(false);
    setPin('');
    if (r.ok) return close();
    if (r.reason === 'locked')
      setError(
        `Bloqueado hasta las ${new Date(r.until).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}`,
      );
    else setError(`PIN incorrecto. Intentos restantes: ${r.remaining}`);
  };

  const press = (d: string) => {
    const next = (pin + d).slice(0, 6);
    setPin(next);
    setError(null);
  };

  return (
    <Modal open={open} onClose={close} title={selected ? selected.full_name : '¿Quién eres?'}>
      {!selected ? (
        <div className="grid grid-cols-2 gap-2">
          {cols
            .filter((c) => c.pin_hash)
            .map((c) => (
              <button
                key={c.id}
                data-testid={`operator-${c.full_name}`}
                onClick={() => setSelected(c)}
                className="rounded-xl bg-slate-100 p-4 text-left hover:bg-slate-200"
              >
                <span className="block font-medium">{c.full_name}</span>
                <span className="text-xs text-slate-500">{c.role}</span>
              </button>
            ))}
          {cols.filter((c) => c.pin_hash).length === 0 && (
            <p className="col-span-2 text-sm text-slate-500">No hay operarios con PIN en esta sucursal.</p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex justify-center gap-2" aria-label="PIN">
            {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
              <span key={i} className={`h-3 w-3 rounded-full ${i < pin.length ? 'bg-slate-900' : 'bg-slate-300'}`} />
            ))}
          </div>
          <ErrorText error={error} />
          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <Button
                key={d}
                variant="secondary"
                size="lg"
                data-testid={`pin-${d}`}
                onClick={() => press(d)}
                disabled={busy}
              >
                {d}
              </Button>
            ))}
            <Button variant="ghost" size="lg" onClick={() => setSelected(null)}>
              Atrás
            </Button>
            <Button variant="secondary" size="lg" data-testid="pin-0" onClick={() => press('0')} disabled={busy}>
              0
            </Button>
            <Button size="lg" data-testid="pin-ok" onClick={() => submit(pin)} disabled={busy || pin.length < 4}>
              OK
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
