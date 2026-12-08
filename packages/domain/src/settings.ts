// Tenant settings with assumption defaults (docs/roadmap/open-questions.md). Stored in tenant.settings.
import { z } from 'zod';

export const TenantSettings = z.object({
  igvRate: z.number().min(0).max(1).default(0.18), // RN-003
  discountApprovalRatio: z.number().min(0).max(1).default(0.1), // supuesto OQ-018
  boletaDniThresholdCents: z.number().int().positive().default(70000), // supuesto OQ-013
  sunatDeadlineDays: z.number().int().positive().default(3), // supuesto OQ-013
  sunatAlertHoursBefore: z.number().int().positive().default(24), // supuesto OQ-013
  trackingDaysAfterDelivery: z.number().int().positive().default(7), // supuesto OQ-011
  pinMaxAttempts: z.number().int().positive().default(5), // RN-041
  pinLockMinutes: z.number().int().positive().default(15), // RN-041
  offlineMaxHours: z.number().int().positive().default(72), // supuesto OQ-007
  defaultCreditTermDays: z.number().int().positive().default(30), // supuesto OQ-005
});
export type TenantSettings = z.infer<typeof TenantSettings>;

export function resolveSettings(raw: unknown): TenantSettings {
  const r = TenantSettings.safeParse(raw ?? {});
  return r.success ? r.data : TenantSettings.parse({});
}
