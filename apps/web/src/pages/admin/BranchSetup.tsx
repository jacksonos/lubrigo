import { useState } from 'react';
import { useQuery } from '@powersync/react';
import { api, errorMessage } from '../../lib/http.ts';
import { deviceId } from '../../lib/device.ts';
import { sessionStore } from '../../lib/session.ts';
import { Badge, Button, Card, Empty, ErrorText, Field, Input, PageHeader, Select, useAction } from '../../ui/kit.tsx';

export function BranchSetup() {
  const branchId = sessionStore.use((s) => s.branchId);
  const { data: bays } = useQuery<{ id: string; name: string; kind: string }>(
    'SELECT id, name, kind FROM bay WHERE branch_id = ? AND active = 1 ORDER BY name',
    [branchId ?? ''],
  );
  const { data: terminals } = useQuery<{ id: string; name: string; device_id: string | null }>(
    'SELECT id, name, device_id FROM terminal WHERE branch_id = ? AND active = 1 ORDER BY name',
    [branchId ?? ''],
  );
  const [bay, setBay] = useState({ name: '', kind: 'lube' });
  const [term, setTerm] = useState('');
  const [branchName, setBranchName] = useState('');
  const addBay = useAction(async () => {
    await api('/api/admin/bays', { body: { branchId, ...bay }, branch: false });
    setBay({ name: '', kind: bay.kind });
  }, errorMessage);
  const addTerm = useAction(async () => {
    await api('/api/admin/terminals', { body: { branchId, name: term }, branch: false });
    setTerm('');
  }, errorMessage);
  const bind = useAction(
    (id: string) =>
      api(`/api/admin/terminals/${id}/device`, { method: 'PUT', body: { deviceId: deviceId() }, branch: false }),
    errorMessage,
  );
  const addBranch = useAction(async () => {
    await api('/api/admin/branches', { body: { name: branchName }, branch: false });
    setBranchName('');
  }, errorMessage);
  return (
    <div className="space-y-4">
      <PageHeader title="Sucursal" subtitle="Bahías de trabajo y cajas (terminales). Requiere conexión." />
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Bahías">
          {bays.length === 0 ? (
            <Empty>Sin bahías.</Empty>
          ) : (
            <ul className="mb-3 flex flex-wrap gap-2">
              {bays.map((b) => (
                <Badge key={b.id} tone={b.kind === 'wash' ? 'blue' : 'amber'}>
                  {b.name}
                </Badge>
              ))}
            </ul>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void addBay.run();
            }}
          >
            <Input
              placeholder="Rampa 1"
              value={bay.name}
              onChange={(e) => setBay({ ...bay, name: e.target.value })}
              required
              data-testid="bay-name"
            />
            <Select value={bay.kind} onChange={(e) => setBay({ ...bay, kind: e.target.value })} className="w-32">
              <option value="lube">Lubricentro</option>
              <option value="wash">Lavado</option>
            </Select>
            <Button type="submit" disabled={addBay.busy} data-testid="bay-add">
              Agregar
            </Button>
          </form>
          <ErrorText error={addBay.error} />
        </Card>
        <Card title="Cajas (terminales)">
          {terminals.length === 0 ? (
            <Empty>Sin cajas.</Empty>
          ) : (
            <ul className="mb-3 space-y-2">
              {terminals.map((t) => (
                <li key={t.id} className="flex items-center justify-between text-sm">
                  <span>
                    {t.name} {t.device_id === deviceId() && <Badge tone="green">este dispositivo</Badge>}
                  </span>
                  {t.device_id !== deviceId() && (
                    <Button size="sm" variant="secondary" onClick={() => bind.run(t.id)}>
                      Usar en este dispositivo
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void addTerm.run();
            }}
          >
            <Input
              placeholder="Caja 1"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              required
              data-testid="terminal-name"
            />
            <Button type="submit" disabled={addTerm.busy} data-testid="terminal-add">
              Agregar
            </Button>
          </form>
          <ErrorText error={addTerm.error ?? bind.error} />
        </Card>
        <Card title="Nueva sucursal">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void addBranch.run();
            }}
          >
            <Field label="Nombre">
              <Input value={branchName} onChange={(e) => setBranchName(e.target.value)} required />
            </Field>
            <Button type="submit" className="self-end" disabled={addBranch.busy}>
              Crear
            </Button>
          </form>
          <ErrorText error={addBranch.error} />
          <p className="mt-2 text-xs text-slate-500">Vuelve a iniciar sesión para verla en el selector.</p>
        </Card>
      </div>
    </div>
  );
}
