import type { z } from 'zod';
import type { Ctx } from './context.ts';
import { httpError } from './errors.ts';

export async function body<S extends z.ZodType>(c: Ctx, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    httpError(400, 'INVALID_JSON');
  }
  const r = schema.safeParse(raw);
  if (!r.success)
    httpError(422, 'VALIDATION_FAILED', r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return r.data;
}
