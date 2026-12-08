import { hash, verify } from '@node-rs/argon2';

// argon2id with OWASP baseline parameters. The same parameters are used for operator PINs
// so shared tablets can verify them offline with hash-wasm.
const OPTS = { memoryCost: 19456, timeCost: 2, parallelism: 1, algorithm: 2 as const };

export const hashSecret = (plain: string) => hash(plain, OPTS);
export const verifySecret = async (encoded: string, plain: string) => {
  try {
    return await verify(encoded, plain);
  } catch {
    return false;
  }
};
