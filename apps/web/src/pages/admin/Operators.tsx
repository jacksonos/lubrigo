import { useState } from 'react';
import { useQuery } from '@powersync/react';
import { api, errorMessage } from '../../lib/http.ts';
import { sessionStore } from '../../lib/session.ts';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorText,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Table,
  useAction,
} from '../../ui/kit.tsx';

type Col = { id: string; full_name: string; role: string; pin_hash: string | null; active: number };

export function Operators() {
  const branchId = sessionStore.use((s) => s.branchId);
  const { data } = useQuery<Col>(
    'SELECT id, full_name, role, pin_hash, active FROM collaborator WHERE branch_id = ? ORDER BY active DESC, full_name',
    [branchId ?? ''],
  );
  const [open, setOpen] = useState(false);
  const [pinFor, setPinFor] = useState<Col | null>(null);
  const deactivate = useAction(
    (id: string) => api(`/api/admin/collaborators/${id}/deactivate`, { method: 'POST' }),
    errorMessage,
  );
  return (
    <div>
      <PageHeader
        title="Operarios"
        subtitle="Colaboradores de la sucursal. Usan PIN en tablets compartidas."
        actions={<Button onClick={() => setOpen(true)}>Nuevo operario</Button>}
      />
      <ErrorText error={deactivate.error} />
      <Card>
        {data.length === 0 ? (
          <Empty>Aún no hay operarios.</Empty>
        ) : (
          <Table head={['Nombre', 'Rol', 'PIN', '']}>
            {data.map((c) => (
              <tr key={c.id} className={c.active ? '' : 'opacity-50'}>
                <td className="px-2 py-2">{c.full_name}</td>
                <td className="px-2 py-2">
                  <Badge>{c.role}</Badge>
                </td>
                <td className="px-2 py-2">
                  {c.pin_hash ? <Badge tone="green">configurado</Badge> : <Badge tone="amber">sin PIN</Badge>}
                </td>
                <td className="px-2 py-2 text-right">
                  {c.active ? (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setPinFor(c)}>
                        Cambiar PIN
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => deactivate.run(c.id)}>
                        Desactivar
                      </Button>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <NewOperator open={open} onClose={() => setOpen(false)} />
      <PinModal col={pinFor} onClose={() => setPinFor(null)} />
    </div>
  );
}

function NewOperator({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [f, setF] = useState({ fullName: '', role: 'OPR', pin: '', docNumber: '', phone: '' });
  const a = useAction(async () => {
    await api('/api/admin/collaborators', {
      body: { ...f, docNumber: f.docNumber || undefined, phone: f.phone || undefined, pin: f.pin || undefined },
    });
    setF({ fullName: '', role: 'OPR', pin: '', docNumber: '', phone: '' });
    onClose();
  }, errorMessage);
  return (
    <Modal open={open} onClose={onClose} title="Nuevo operario">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run();
        }}
      >
        <Field label="Nombre completo">
          <Input
            value={f.fullName}
            onChange={(e) => setF({ ...f, fullName: e.target.value })}
            required
            data-testid="col-name"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Rol">
            <Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
              <option value="OPR">Operario</option>
              <option value="CSH">Cajero</option>
            </Select>
          </Field>
          <Field label="PIN" hint="4 a 6 dígitos">
            <Input
              inputMode="numeric"
              pattern="\d{4,6}"
              value={f.pin}
              onChange={(e) => setF({ ...f, pin: e.target.value })}
              data-testid="col-pin"
            />
          </Field>
          <Field label="DNI">
            <Input value={f.docNumber} onChange={(e) => setF({ ...f, docNumber: e.target.value })} />
          </Field>
          <Field label="Teléfono">
            <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          </Field>
        </div>
        <ErrorText error={a.error} />
        <Button type="submit" className="w-full" disabled={a.busy} data-testid="col-save">
          Guardar
        </Button>
      </form>
    </Modal>
  );
}

function PinModal({ col, onClose }: { col: Col | null; onClose: () => void }) {
  const [pin, setPin] = useState('');
  const a = useAction(async () => {
    await api(`/api/admin/collaborators/${col!.id}/pin`, { method: 'PUT', body: { pin } });
    setPin('');
    onClose();
  }, errorMessage);
  return (
    <Modal open={!!col} onClose={onClose} title={`PIN de ${col?.full_name ?? ''}`}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run();
        }}
      >
        <Field label="Nuevo PIN" hint="4 a 6 dígitos">
          <Input inputMode="numeric" pattern="\d{4,6}" value={pin} onChange={(e) => setPin(e.target.value)} required />
        </Field>
        <ErrorText error={a.error} />
        <Button type="submit" className="w-full" disabled={a.busy}>
          Guardar
        </Button>
      </form>
    </Modal>
  );
}
