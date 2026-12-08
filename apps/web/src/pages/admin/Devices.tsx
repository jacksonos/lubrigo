import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../lib/http.ts';
import { deviceId } from '../../lib/device.ts';
import { sessionStore } from '../../lib/session.ts';
import { Badge, Button, Card, ErrorText, PageHeader, Select, Table, useAction } from '../../ui/kit.tsx';

type Device = {
  id: string;
  name: string;
  kind: string;
  branchId: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
};

export function Devices() {
  const session = sessionStore.use((s) => s.session)!;
  const [rows, setRows] = useState<Device[]>([]);
  const load = useAction(
    async () => setRows(await api<Device[]>('/api/admin/devices', { branch: false })),
    errorMessage,
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void load.run(), []);
  const update = useAction(async (d: Device, kind: string, branchId: string) => {
    await api(`/api/admin/devices/${d.id}`, { method: 'PUT', body: { kind, branchId }, branch: false });
    await load.run();
  }, errorMessage);
  const revoke = useAction(async (id: string) => {
    if (!confirm('¿Revocar este dispositivo? Deberá iniciar sesión de nuevo y se borrarán sus datos locales.')) return;
    await api(`/api/admin/devices/${id}/revoke`, { method: 'POST', branch: false });
    await load.run();
  }, errorMessage);
  return (
    <div>
      <PageHeader
        title="Dispositivos"
        subtitle="Una tablet compartida usa PIN de operario. Revoca un equipo perdido."
      />
      <ErrorText error={load.error ?? update.error ?? revoke.error} />
      <Card>
        <Table head={['Nombre', 'Sucursal', 'Modo', 'Último uso', '']}>
          {rows.map((d) => (
            <tr key={d.id} className={d.revokedAt ? 'opacity-50' : ''}>
              <td className="px-2 py-2">
                {d.name} {d.id === deviceId() && <Badge tone="blue">este</Badge>}{' '}
                {d.revokedAt && <Badge tone="red">revocado</Badge>}
              </td>
              <td className="px-2 py-2">
                <Select
                  value={d.branchId}
                  disabled={!!d.revokedAt}
                  onChange={(e) => update.run(d, d.kind, e.target.value)}
                  className="py-1"
                >
                  {session.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </td>
              <td className="px-2 py-2">
                <Select
                  value={d.kind}
                  disabled={!!d.revokedAt}
                  onChange={(e) => update.run(d, e.target.value, d.branchId)}
                  className="py-1"
                  data-testid={`device-kind-${d.id}`}
                >
                  <option value="personal">Personal</option>
                  <option value="shared">Compartida (PIN)</option>
                </Select>
              </td>
              <td className="px-2 py-2 text-slate-500">
                {d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString('es-PE') : '—'}
              </td>
              <td className="px-2 py-2 text-right">
                {!d.revokedAt && (
                  <Button size="sm" variant="ghost" onClick={() => revoke.run(d.id)}>
                    Revocar
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <p className="mt-3 text-xs text-slate-500">
        El cambio de modo se aplica al volver a iniciar sesión en ese dispositivo.
      </p>
    </div>
  );
}
