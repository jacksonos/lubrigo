import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { Role } from '@lubriflow/domain';
import { ALG, KID, privateKey, publicKey } from './keys.ts';
import { config } from '../config.ts';

export type AccessClaims = {
  sub: string; // user id
  tid: string; // tenant id
  did: string | null; // device id
  roles: Record<string, Role>; // branchId -> role
};

const ISSUER = 'lubriflow';

export async function signAccess(c: AccessClaims): Promise<string> {
  return new SignJWT({ tid: c.tid, did: c.did, roles: c.roles, typ: 'access' })
    .setProtectedHeader({ alg: ALG, kid: KID })
    .setIssuer(ISSUER)
    .setAudience('lubriflow-api')
    .setSubject(c.sub)
    .setIssuedAt()
    .setExpirationTime(`${config.accessTtlSec}s`)
    .sign(privateKey);
}

export async function verifyAccess(token: string): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, publicKey, { issuer: ISSUER, audience: 'lubriflow-api' });
    if (payload.typ !== 'access' || !payload.sub) return null;
    return {
      sub: payload.sub,
      tid: String(payload.tid),
      did: (payload.did as string | null) ?? null,
      roles: (payload.roles as Record<string, Role>) ?? {},
    };
  } catch {
    return null;
  }
}

/** Token for the PowerSync Service; claims drive the Sync Streams. */
export async function signPowerSync(c: { sub: string; tenantId: string; branchIds: string[]; deviceId: string }) {
  return new SignJWT({ tenant_id: c.tenantId, branch_ids: c.branchIds, device_id: c.deviceId })
    .setProtectedHeader({ alg: ALG, kid: KID })
    .setSubject(c.sub)
    .setAudience('powersync')
    .setIssuedAt()
    .setExpirationTime(`${config.powersyncTtlSec}s`)
    .sign(privateKey);
}

export function newOpaqueToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: sha256(token) };
}

export function sha256(v: string): string {
  return createHash('sha256').update(v).digest('hex');
}
