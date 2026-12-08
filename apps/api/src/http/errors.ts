import { HTTPException } from 'hono/http-exception';

export function httpError(
  status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503,
  code: string,
  message?: string,
): never {
  throw new HTTPException(status, { message: message ?? code, cause: { code } });
}
