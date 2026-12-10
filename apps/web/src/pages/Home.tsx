import { useQuery } from '@powersync/react';
import { can } from '@lubriflow/domain';
import { issue } from '../lib/commands.ts';
import { Link } from '../lib/router.tsx';
import { currentRole, sessionStore } from '../lib/session.ts';
import { NAV } from '../ui/Layout.tsx';
import { Badge, Button, Card, Empty, PageHeader } from '../ui/kit.tsx';

type Alert = { id: string; kind: string; severity: string; message: string; created_at: string };
type Rejected = { id: string; type: string; reject_code: string; reject_detail: string | null; client_ts: string };

export const REJECT_LABEL: Record<string, string> = {
  STALE_STATE: 'Otro dispositivo cambió el dato antes',
  INVALID_TRANSITION: 'Cambio de estado no permitido',
  DUPLICATE_OPEN_ORDER: 'Ya hay una orden abierta para esa placa',
  FORBIDDEN: 'Sin permiso para la acción',
  FORBIDDEN_SCOPE: 'Fuera de tu sucursal o usuario',
  DEVICE_REVOKED: 'Dispositivo revocado',
  NO_PRICE: 'Sin precio para el tipo de vehículo',
  SERIES_GAP: 'Correlativo fuera de orden',
  PAYMENT_MISMATCH: 'Los pagos no coinciden con el total',
  DOC_REQUIRED: 'El comprobante requiere documento del cliente',
  DISCOUNT_NEEDS_APPROVAL: 'El descuento necesita aprobación',
  CREDIT_LIMIT: 'Supera el límite de crédito',
  CASH_SESSION_REQUIRED: 'No hay una caja abierta',
  CASH_SESSION_OPEN: 'La caja ya está abierta',
  NOT_PAID: 'La orden no tiene una venta registrada',
  INTERNAL_ERROR: 'Error interno (avisado al soporte)',
};

export function Home() {
  const session = sessionStore.use((s) => s.session);
  const branchId = sessionStore.use((s) => s.branchId);
  const role = currentRole();
  const { data: alerts } = useQuery<Alert>(
    'SELECT id, kind, severity, message, created_at FROM alert WHERE branch_id = ? AND resolved_at IS NULL ORDER BY created_at DESC LIMIT 20',
    [branchId ?? ''],
  );
  const { data: rejected } = useQuery<Rejected>(
    "SELECT id, type, reject_code, reject_detail, client_ts FROM command_log WHERE result = 'rejected' ORDER BY device_seq DESC LIMIT 20",
  );
  const tiles = NAV.filter((n) => n.to !== '/' && (!n.cap || (role && can(role, n.cap))));

  return (
    <div className="space-y-4">
      <PageHeader
        title={`Hola, ${session?.user.fullName.split(' ')[0] ?? ''}`}
        subtitle={role ? `Rol en esta sucursal: ${role}` : undefined}
      />
      {tiles.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {tiles.map((t) => (
            <Link
              key={t.to}
              to={t.to}
              className="rounded-xl bg-white p-4 font-medium shadow-sm ring-1 ring-slate-200 hover:ring-slate-400"
            >
              {t.label}
            </Link>
          ))}
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Alertas de la sucursal">
          {alerts.length === 0 ? (
            <Empty>Sin alertas.</Empty>
          ) : (
            <ul className="space-y-2" data-testid="alerts">
              {alerts.map((a) => (
                <li key={a.id} className="flex items-start justify-between gap-2 rounded-lg bg-slate-50 p-3 text-sm">
                  <div>
                    <Badge tone={a.severity === 'critical' ? 'red' : a.severity === 'warning' ? 'amber' : 'slate'}>
                      {a.kind}
                    </Badge>
                    <p className="mt-1">{a.message}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      issue('ResolveAlert', { alertId: a.id }, async (tx, c) => {
                        await tx.execute('UPDATE alert SET resolved_at = ? WHERE id = ?', [c.now, a.id]);
                      })
                    }
                  >
                    Resolver
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Acciones rechazadas en este dispositivo">
          {rejected.length === 0 ? (
            <Empty>Ninguna.</Empty>
          ) : (
            <ul className="space-y-2" data-testid="rejected">
              {rejected.map((r) => (
                <li key={r.id} className="rounded-lg bg-red-50 p-3 text-sm" data-testid={`rejected-${r.reject_code}`}>
                  <span className="font-medium">{r.type}</span>: {REJECT_LABEL[r.reject_code] ?? r.reject_code}
                  {r.reject_detail && <span className="block text-xs text-slate-500">{r.reject_detail}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
