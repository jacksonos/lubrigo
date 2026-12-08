import type { Context, MiddlewareHandler } from 'hono';
import type { Db } from '@lubriflow/db';
import type { Role } from '@lubriflow/domain';
import type { AccessClaims } from '../auth/tokens.ts';
import type { Cache } from '../infra/cache.ts';
import type { Queues } from '../infra/queue.ts';
import type { Storage } from '../infra/storage.ts';
import type { BillingProvider } from '../modules/billing/provider.ts';

export type Deps = {
  db: Db;
  cache: Cache;
  queues: Queues;
  storage: Storage;
  billing: BillingProvider;
};

export type Auth = AccessClaims & { branchId: string | null; role: Role | null };

export type Env = { Variables: { deps: Deps; auth: Auth } };
export type Ctx = Context<Env>;
export type Mw = MiddlewareHandler<Env>;
