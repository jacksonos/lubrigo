import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../lib/http.ts';
import { Button, Card, ErrorText, Field, Input, PageHeader, useAction } from '../../ui/kit.tsx';

type S = Record<string, number>;
const FIELDS: { key: string; label: string; hint: string; scale?: number }[] = [
  { key: 'discountApprovalRatio', label: 'Descuento sin aprobación (%)', hint: 'Supuesto OQ-018', scale: 100 },
  { key: 'boletaDniThresholdCents', label: 'Boleta exige DNI desde (S/)', hint: 'Supuesto OQ-013', scale: 0.01 },
  { key: 'sunatDeadlineDays', label: 'Plazo de envío a SUNAT (días)', hint: 'Supuesto OQ-013' },
  {
    key: 'trackingDaysAfterDelivery',
    label: 'Link de seguimiento activo tras entrega (días)',
    hint: 'Supuesto OQ-011',
  },
  { key: 'pinMaxAttempts', label: 'Intentos de PIN antes de bloquear', hint: 'RN-041' },
  { key: 'defaultCreditTermDays', label: 'Plazo de crédito por defecto (días)', hint: 'Supuesto OQ-005' },
];

export function Settings() {
  const [s, setS] = useState<S | null>(null);
  const load = useAction(async () => setS(await api<S>('/api/admin/settings', { branch: false })), errorMessage);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void load.run(), []);
  const save = useAction(
    async () => setS(await api<S>('/api/admin/settings', { method: 'PUT', body: s, branch: false })),
    errorMessage,
  );
  if (!s) return <ErrorText error={load.error} />;
  return (
    <div>
      <PageHeader title="Configuración" subtitle="Valores del negocio. Los supuestos se revisarán con el uso real." />
      <Card>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save.run();
          }}
        >
          {FIELDS.map((f) => (
            <Field key={f.key} label={f.label} hint={f.hint}>
              <Input
                type="number"
                step="any"
                value={(s[f.key] ?? 0) * (f.scale ?? 1)}
                onChange={(e) => setS({ ...s, [f.key]: Number(e.target.value) / (f.scale ?? 1) })}
              />
            </Field>
          ))}
          <div className="sm:col-span-2">
            <ErrorText error={save.error} />
          </div>
          <Button type="submit" disabled={save.busy}>
            Guardar
          </Button>
        </form>
      </Card>
    </div>
  );
}
