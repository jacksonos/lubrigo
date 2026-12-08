import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { schema } from '@lubriflow/db';
import { reject } from '@lubriflow/domain';
import { defineCommand } from '../../sync/registry.ts';

export const ResolveAlert = defineCommand({
  type: 'ResolveAlert',
  version: 1,
  cap: 'board.view',
  schema: z.object({ alertId: z.uuid() }),
  async handle(tx, ctx, p) {
    const rows = await tx
      .update(schema.alert)
      .set({ resolvedAt: ctx.clientTs, resolvedBy: ctx.actorId })
      .where(and(eq(schema.alert.id, p.alertId), isNull(schema.alert.resolvedAt)))
      .returning({ id: schema.alert.id });
    if (rows.length === 0) reject('NOT_FOUND');
  },
});
