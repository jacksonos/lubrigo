import { useEffect, useState } from 'react';
import { ROLES, canGrant, type Role } from '@lubriflow/domain';
import { api, errorMessage } from '../../lib/http.ts';
import { sessionStore } from '../../lib/session.ts';
import {
  Badge,
  Button,
  Card,
  ErrorText,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Table,
  useAction,
} from '../../ui/kit.tsx';

type User = { id: string; email: string; fullName: string; active: boolean; roles: { branchId: string; role: Role }[] };

export function Team() {
  const session = sessionStore.use((s) => s.session)!;
  const [users, setUsers] = useState<User[]>([]);
  const [open, setOpen] = useState(false);
  const load = useAction(async () => setUsers(await api<User[]>('/api/admin/users', { branch: false })), errorMessage);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void load.run(), []);
  const branchName = (id: string) => session.branches.find((b) => b.id === id)?.name ?? '—';
  const deactivate = useAction(async (id: string) => {
    await api(`/api/admin/users/${id}/deactivate`, { method: 'POST', branch: false });
    await load.run();
  }, errorMessage);

  return (
    <div>
      <PageHeader
        title="Equipo"
        subtitle="Usuarios con acceso por email. Requiere conexión."
        actions={<Button onClick={() => setOpen(true)}>Nuevo usuario</Button>}
      />
      <ErrorText error={load.error ?? deactivate.error} />
      <Card>
        <Table head={['Nombre', 'Email', 'Roles', '']}>
          {users.map((u) => (
            <tr key={u.id}>
              <td className="px-2 py-2">
                {u.fullName} {!u.active && <Badge tone="red">inactivo</Badge>}
              </td>
              <td className="px-2 py-2 text-slate-600">{u.email}</td>
              <td className="px-2 py-2">
                {u.roles.map((r) => (
                  <Badge key={r.branchId} tone="blue">
                    {branchName(r.branchId)}: {r.role}
                  </Badge>
                ))}
              </td>
              <td className="px-2 py-2 text-right">
                {u.active && u.id !== session.user.id && (
                  <Button size="sm" variant="ghost" onClick={() => deactivate.run(u.id)}>
                    Desactivar
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <NewUser open={open} onClose={() => setOpen(false)} onCreated={() => load.run()} />
    </div>
  );
}

function NewUser({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const session = sessionStore.use((s) => s.session)!;
  const [f, setF] = useState({
    fullName: '',
    email: '',
    password: '',
    branchId: session.branches[0]?.id ?? '',
    role: 'CSH' as Role,
  });
  const myRole = session.roles[f.branchId];
  const grantable = ROLES.filter((r) => myRole && canGrant(myRole, r));
  const a = useAction(async () => {
    await api('/api/admin/users', {
      body: {
        fullName: f.fullName,
        email: f.email,
        password: f.password,
        roles: [{ branchId: f.branchId, role: f.role }],
      },
      branch: false,
    });
    onCreated();
    onClose();
  }, errorMessage);
  return (
    <Modal open={open} onClose={onClose} title="Nuevo usuario">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run();
        }}
      >
        <Field label="Nombre completo">
          <Input value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} required />
        </Field>
        <Field label="Email">
          <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
        </Field>
        <Field label="Contraseña inicial" hint="Mínimo 10 caracteres">
          <Input
            type="password"
            minLength={10}
            value={f.password}
            onChange={(e) => setF({ ...f, password: e.target.value })}
            required
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Sucursal">
            <Select value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })}>
              {session.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Rol">
            <Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
              {grantable.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <ErrorText error={a.error} />
        <Button type="submit" className="w-full" disabled={a.busy}>
          Crear
        </Button>
      </form>
    </Modal>
  );
}
