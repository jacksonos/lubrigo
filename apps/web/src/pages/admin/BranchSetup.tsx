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
  const { data: series } = useQuery<{
    id: string;
    terminal_id: string;
    doc_type: string;
    code: string;
    last_number: number;
  }>(
    'SELECT id, terminal_id, doc_type, code, last_number FROM document_series WHERE branch_id = ? AND active = 1 ORDER BY code',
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
                <li key={t.id} className="space-y-1 text-sm">
                  <div className="flex items-center justify-between">
                    <span>
                      {t.name} {t.device_id === deviceId() && <Badge tone="green">este dispositivo</Badge>}
                    </span>
                    {t.device_id !== deviceId() && (
                      <Button size="sm" variant="secondary" onClick={() => bind.run(t.id)}>
                        Usar en este dispositivo
                      </Button>
                    )}
                  </div>
                  <TerminalSeries terminalId={t.id} series={series.filter((x) => x.terminal_id === t.id)} />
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

const DOC_LABEL: Record<string, string> = {
  boleta: 'Boleta',
  factura: 'Factura',
  nc_b: 'NC boleta',
  nc_f: 'NC factura',
};

function TerminalSeries({
  terminalId,
  series,
}: {
  terminalId: string;
  series: { id: string; doc_type: string; code: string; last_number: number }[];
}) {
  const [docType, setDocType] = useState('boleta');
  const [code, setCode] = useState('');
  const add = useAction(async () => {
    await api('/api/admin/series', { body: { terminalId, docType, code: code.trim().toUpperCase() }, branch: false });
    setCode('');
  }, errorMessage);
  return (
    <div className="rounded-lg bg-slate-50 p-2">
      <div className="mb-2 flex flex-wrap gap-1" data-testid={`series-${terminalId}`}>
        {series.length === 0 && <span className="text-xs text-slate-500">Sin series.</span>}
        {series.map((x) => (
          <Badge key={x.id} tone="slate">
            {DOC_LABEL[x.doc_type] ?? x.doc_type} {x.code} (último {x.last_number})
          </Badge>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add.run();
        }}
      >
        <Select
          value={docType}
          onChange={(e) => setDocType(e.target.value)}
          className="w-32"
          data-testid="series-doc-type"
        >
          {Object.entries(DOC_LABEL).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
        <Input
          placeholder={docType === 'factura' || docType === 'nc_f' ? 'F001' : 'B001'}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          required
          className="w-24"
          data-testid="series-code"
        />
        <Button type="submit" size="sm" disabled={add.busy} data-testid="series-add">
          Crear serie
        </Button>
      </form>
      <ErrorText error={add.error} />
    </div>
  );
}
