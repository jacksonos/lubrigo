import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { SignJWT, jwtVerify } from 'jose';
import postgres from 'postgres';
import { ALG, KID, jwks, privateKey, publicKey } from './keys.ts';
import { processCommand, type Auth } from './commands.ts';

const PORT = Number(process.env.API_PORT ?? 18787);
const AUDIENCE = 'powersync';
const TOKEN_TTL = '30m';

const sql = postgres(process.env.DATABASE_URL ?? 'postgres://spike_app:spike_app@127.0.0.1:55432/lubriflow_spike', {
  max: 10,
});

const app = new Hono();
app.use('*', cors());

app.get('/health', (c) => c.json({ ok: true }));

// PowerSync fetches the public key from here (client_auth.jwks_uri).
app.get('/jwks', (c) => c.json(jwks));

// DEV ONLY: issues a device token for any tenant/branches. Real auth comes in F0 stage 4.
app.post('/dev/token', async (c) => {
  const body = await c.req.json<{ tenantId: string; branchIds: string[]; deviceId: string }>();
  const token = await new SignJWT({ tenant_id: body.tenantId, branch_ids: body.branchIds, device_id: body.deviceId })
    .setProtectedHeader({ alg: ALG, kid: KID })
    .setSubject(body.deviceId)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(TOKEN_TTL)
    .sign(privateKey);
  return c.json({ token });
});

async function authenticate(header: string | undefined): Promise<Auth | null> {
  if (!header?.startsWith('Bearer ')) return null;
  try {
    const { payload } = await jwtVerify(header.slice(7), publicKey, { audience: AUDIENCE });
    return {
      tenantId: String(payload.tenant_id),
      branchIds: (payload.branch_ids as string[]) ?? [],
      deviceId: String(payload.device_id),
    };
  } catch {
    return null;
  }
}

// Receives a batch of commands in device order and applies them one by one.
app.post('/commands', async (c) => {
  const auth = await authenticate(c.req.header('authorization'));
  if (!auth) return c.json({ error: 'unauthorized' }, 401);
  const body = await c.req.json<{ commands: unknown[] }>();
  if (!Array.isArray(body?.commands)) return c.json({ error: 'commands must be an array' }, 400);

  const results = [];
  for (const raw of body.commands) results.push(await processCommand(sql, auth, raw));
  return c.json({ results });
});

serve({ fetch: app.fetch, port: PORT, hostname: '0.0.0.0' });
console.log(`spike api on :${PORT}`);
