// SUNAT delivery (state-sunat-document.mmd): send a document through the BillingProvider and
// monitor pending documents against the legal deadline (RN-026). Wired by the worker.
import { and, eq, sql } from 'drizzle-orm';
import { schema, withTenant } from '@lubriflow/db';
import { resolveSettings, uuidv7 } from '@lubriflow/domain';
import type { Deps } from '../../http/context.ts';
import type { BillingDocument, BillingResult } from './provider.ts';

const { electronicDocument, saleLine, tenant, alert } = schema;
const FINAL = ['accepted', 'observed', 'rejected', 'voided'];
/** A document 'sending' for less than this is considered in flight in another worker. */
const SENDING_TAKEOVER_MS = 5 * 60_000;
const SENDING_REQUEUE_MS = 10 * 60_000;

export async function sendDocument(
  deps: Deps,
  { tenantId, documentId }: { tenantId: string; documentId: string },
): Promise<{ skipped: true } | { status: string }> {
  const prepared = await withTenant(deps.db, tenantId, async (tx) => {
    const [d] = await tx
      .select()
      .from(electronicDocument)
      .where(eq(electronicDocument.id, documentId))
      .for('update', { skipLocked: true });
    if (!d || FINAL.includes(d.sunatStatus)) return null;
    if (d.sunatStatus === 'sending' && Date.now() - d.updatedAt.getTime() < SENDING_TAKEOVER_MS) return null;
    await tx
      .update(electronicDocument)
      .set({ sunatStatus: 'sending', attempts: d.attempts + 1, updatedAt: new Date() })
      .where(eq(electronicDocument.id, d.id));
    const [t] = await tx.select({ ruc: tenant.ruc }).from(tenant).where(eq(tenant.id, tenantId));
    const lines = await tx.select().from(saleLine).where(eq(saleLine.saleId, d.saleId));
    let modifies: BillingDocument['modifies'];
    if (d.modifiesId) {
      const [o] = await tx.select().from(electronicDocument).where(eq(electronicDocument.id, d.modifiesId));
      if (o) modifies = { series: o.series, number: o.number, reason: d.reason ?? '' };
    }
    const doc: BillingDocument = {
      tenantRuc: t!.ruc,
      docType: d.docType as BillingDocument['docType'],
      series: d.series,
      number: d.number,
      issueDate: d.issueTs.toISOString(),
      customer: {
        docType: d.customerDocType as 'DNI' | 'RUC' | 'NONE',
        docNumber: d.customerDocNumber,
        name: d.customerName,
      },
      lines: lines.map((l) => ({
        description: l.description,
        qty: l.qty,
        unitPriceCents: l.unitPriceCents,
        totalCents: l.totalCents,
      })),
      totalCents: d.totalCents,
      baseCents: d.baseCents,
      igvCents: d.igvCents,
      ...(modifies ? { modifies } : {}),
    };
    return { doc, row: d };
  });
  if (!prepared) return { skipped: true };
  const { doc, row } = prepared;

  let result: BillingResult;
  try {
    result = await deps.billing.send(doc);
  } catch (err) {
    result = { status: 'transient_error', message: err instanceof Error ? err.message : String(err) };
  }

  await withTenant(deps.db, tenantId, async (tx) => {
    const id = row.id;
    if (result.status === 'accepted') {
      const observed = (result.observations?.length ?? 0) > 0;
      await tx
        .update(electronicDocument)
        .set({
          sunatStatus: observed ? 'observed' : 'accepted',
          cdr: result.cdr,
          providerMessage: observed ? result.observations!.join('; ') : null,
          sentAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(electronicDocument.id, id));
      if (row.modifiesId)
        await tx
          .update(electronicDocument)
          .set({ sunatStatus: 'voided', updatedAt: new Date() })
          .where(eq(electronicDocument.id, row.modifiesId));
    } else if (result.status === 'rejected') {
      await tx
        .update(electronicDocument)
        .set({ sunatStatus: 'rejected', providerMessage: `${result.code}: ${result.message}`, updatedAt: new Date() })
        .where(eq(electronicDocument.id, id));
      // A rejected credit note leaves the sale billable again so a new one can be issued.
      if (row.modifiesId)
        await tx.update(schema.sale).set({ status: 'completed' }).where(eq(schema.sale.id, row.saleId));
      await tx.insert(alert).values({
        id: uuidv7(),
        tenantId,
        branchId: row.branchId,
        kind: 'sunat_rejected',
        severity: 'critical',
        message: `SUNAT rechazó ${row.series}-${row.number}: ${result.message}`,
        data: { documentId: id, code: result.code },
      });
    } else {
      await tx
        .update(electronicDocument)
        .set({ sunatStatus: 'error', providerMessage: result.message, updatedAt: new Date() })
        .where(eq(electronicDocument.id, id));
    }
  });

  if (result.status === 'transient_error') throw new Error(`SUNAT transient error: ${result.message}`);
  return { status: result.status };
}

export async function monitorDeadlines(deps: Deps): Promise<{ alerts: number; requeued: number }> {
  const res = await deps.db.execute<{
    id: string;
    tenant_id: string;
    branch_id: string;
    series: string;
    number: number;
    issue_ts: Date | string;
    sunat_status: string;
    updated_at: Date | string;
  }>(sql`select * from sunat_pending_documents()`);
  const now = Date.now();
  const settingsByTenant = new Map<string, ReturnType<typeof resolveSettings>>();
  let alerts = 0;
  let requeued = 0;
  for (const r of res.rows) {
    const issued = new Date(r.issue_ts).getTime();
    let settings = settingsByTenant.get(r.tenant_id);
    if (!settings) {
      const [t] = await withTenant(deps.db, r.tenant_id, (tx) =>
        tx.select({ settings: tenant.settings }).from(tenant).where(eq(tenant.id, r.tenant_id)),
      );
      settings = resolveSettings(t?.settings);
      settingsByTenant.set(r.tenant_id, settings);
    }
    const limit = issued + settings.sunatDeadlineDays * 86_400_000 - settings.sunatAlertHoursBefore * 3_600_000;
    if (now >= limit) {
      const dedupeKey = `sunat_deadline:${r.id}`;
      const created = await withTenant(deps.db, r.tenant_id, async (tx) => {
        const [exists] = await tx
          .select({ id: alert.id })
          .from(alert)
          .where(and(eq(alert.dedupeKey, dedupeKey)));
        if (exists) return false;
        await tx.insert(alert).values({
          id: uuidv7(),
          tenantId: r.tenant_id,
          branchId: r.branch_id,
          kind: 'sunat_deadline',
          severity: 'critical',
          message: `El comprobante ${r.series}-${r.number} está próximo a vencer el plazo de envío a SUNAT`,
          data: { documentId: r.id },
          dedupeKey,
        });
        return true;
      });
      if (created) alerts++;
    }
    const stuckSending = r.sunat_status === 'sending' && now - new Date(r.updated_at).getTime() > SENDING_REQUEUE_MS;
    if (((r.sunat_status === 'queued' || r.sunat_status === 'error') && now - issued > 10 * 60_000) || stuckSending) {
      await deps.queues.requeue('sunat-send', r.id, { tenantId: r.tenant_id, documentId: r.id });
      requeued++;
    }
  }
  return { alerts, requeued };
}
