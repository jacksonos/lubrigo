// Ed25519 signing key for spike tokens, created once and kept in api/.keys/.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { exportJWK, generateKeyPair, importJWK, type JWK, type CryptoKey } from 'jose';

const DIR = new URL('./.keys/', import.meta.url);
const FILE = new URL('signing-key.json', DIR);
export const KID = 'spike-ed25519-1';
export const ALG = 'EdDSA';

async function loadOrCreate(): Promise<{ privateJwk: JWK; publicJwk: JWK }> {
  if (existsSync(FILE)) return JSON.parse(readFileSync(FILE, 'utf8'));
  const { privateKey, publicKey } = await generateKeyPair(ALG, { crv: 'Ed25519', extractable: true });
  const pair = { privateJwk: await exportJWK(privateKey), publicJwk: await exportJWK(publicKey) };
  mkdirSync(DIR, { recursive: true });
  writeFileSync(FILE, JSON.stringify(pair), { mode: 0o600 });
  return pair;
}

const pair = await loadOrCreate();
export const privateKey = (await importJWK(pair.privateJwk, ALG)) as CryptoKey;
export const publicKey = (await importJWK(pair.publicJwk, ALG)) as CryptoKey;
export const jwks = { keys: [{ ...pair.publicJwk, kid: KID, alg: ALG, use: 'sig' }] };
