import { integer, timestamp, uuid } from 'drizzle-orm/pg-core';

// Every tenant-owned table: id (UUIDv7, often client-generated), tenant_id and timestamps.
export const id = () => uuid('id').primaryKey();
export const tenantId = () => uuid('tenant_id').notNull();
export const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
export const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
export const ts = (name: string) => timestamp(name, { withTimezone: true });
/** Money in integer cents (PEN). */
export const cents = (name: string) => integer(name);
