import { bigint, index, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, tenantId, ts } from './_columns.ts';

// One row per command (ADR-002). PK = client UUIDv7 gives idempotency.
export const commandLog = pgTable(
  'command_log',
  {
    id: id(),
    tenantId: tenantId(),
    branchId: uuid('branch_id').notNull(),
    deviceId: uuid('device_id').notNull(),
    actorId: uuid('actor_id').notNull(),
    actorKind: text('actor_kind').notNull(),
    deviceSeq: bigint('device_seq', { mode: 'number' }).notNull(),
    type: text('type').notNull(),
    version: integer('version').notNull(),
    payload: jsonb('payload').notNull(),
    result: text('result').notNull(), // applied | rejected
    rejectCode: text('reject_code'),
    rejectDetail: text('reject_detail'),
    clientTs: ts('client_ts').notNull(),
    serverTs: ts('server_ts').notNull().defaultNow(),
  },
  (t) => [index('command_log_device_idx').on(t.deviceId, t.serverTs)],
);

// Transactional outbox: external effects are published to BullMQ after commit (ADR-004).
export const outbox = pgTable(
  'outbox',
  {
    id: id(),
    tenantId: tenantId(),
    topic: text('topic').notNull(),
    jobId: text('job_id').notNull(),
    payload: jsonb('payload').notNull(),
    commandId: uuid('command_id'),
    createdAt: createdAt(),
    dispatchedAt: ts('dispatched_at'),
    attempts: integer('attempts').notNull().default(0),
  },
  (t) => [index('outbox_pending_idx').on(t.createdAt)],
);

// Alerts for the branch: series gaps, negative stock, SUNAT deadlines, stuck queues...
export const alert = pgTable(
  'alert',
  {
    id: id(),
    tenantId: tenantId(),
    branchId: uuid('branch_id'),
    kind: text('kind').notNull(),
    severity: text('severity').notNull().default('warning'), // info | warning | critical
    message: text('message').notNull(),
    data: jsonb('data').notNull().default({}),
    dedupeKey: text('dedupe_key'),
    createdAt: createdAt(),
    resolvedAt: ts('resolved_at'),
    resolvedBy: uuid('resolved_by'),
  },
  (t) => [index('alert_open_idx').on(t.tenantId, t.resolvedAt)],
);

// Postgres fallback for rate limiting when Redis is unavailable (redis-strategy). No tenant data.
import { primaryKey } from 'drizzle-orm/pg-core';
export const rateLimitCounter = pgTable(
  'rate_limit_counter',
  {
    key: text('key').notNull(),
    windowStart: ts('window_start').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);
