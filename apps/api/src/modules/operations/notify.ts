// After-commit fan-out for order changes: drop the public snapshot and notify SSE listeners.
import type { CommandCtx } from '../../sync/registry.ts';

export function orderChanged(ctx: CommandCtx, orderId: string) {
  ctx.afterCommit(async () => {
    const { cache } = ctx.deps;
    await cache.del(cache.tkey(ctx.tenantId, `track:${orderId}`));
    await cache.publish(cache.tkey(ctx.tenantId, `os:${orderId}`), { orderId, at: Date.now() });
  });
}
