// Ed25519 signing key. Production: JWT_PRIVATE_JWK (JSON). Dev: generated once into .keys/.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { exportJWK, generateKeyPair, importJWK, type CryptoKey, type JWK } from 'jose';

export const ALG = 'EdDSA';

type Pair = { kid: string; privateJwk: JWK; publicJwk: JWK };

async function loadPair(): Promise<Pair> {
  if (process.env.JWT_PRIVATE_JWK) {
    const privateJwk = JSON.parse(process.env.JWT_PRIVATE_JWK) as JWK;
    const { d: _d, ...publicJwk } = privateJwk;
    return { kid: privateJwk.kid ?? 'lf-1', privateJwk, publicJwk };
  }
  const dir = new URL('../../.keys/', import.meta.url);
  const file = new URL('jwt-ed25519.json', dir);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as Pair;
  const { privateKey, publicKey } = await generateKeyPair(ALG, { crv: 'Ed25519', extractable: true });
  const pair: Pair = {
    kid: `lf-${Date.now()}`,
    privateJwk: await exportJWK(privateKey),
    publicJwk: await exportJWK(publicKey),
  };
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify(pair), { mode: 0o600 });
  return pair;
}

const pair = await loadPair();
export const KID = pair.kid;
export const privateKey = (await importJWK(pair.privateJwk, ALG)) as CryptoKey;
export const publicKey = (await importJWK(pair.publicJwk, ALG)) as CryptoKey;
export const jwks = { keys: [{ ...pair.publicJwk, kid: KID, alg: ALG, use: 'sig' }] };
