-- Idempotent: runs after every migration as lubriflow_migrator.
-- 1) Every table with tenant_id gets ENABLE + FORCE RLS and a tenant_isolation policy.
-- 2) The tenant table itself is isolated by id.
-- 3) The runtime role gets DML grants; PowerSync gets SELECT.
-- 4) Synced tables are added to the powersync publication.
DO $$
DECLARE
  t record;
  synced text[] := ARRAY[
    'tenant', 'branch', 'collaborator', 'bay', 'terminal', 'device', 'user_branch_role', 'app_user_public',
    'command_log', 'alert',
    'customer', 'vehicle', 'vehicle_driver', 'service', 'service_price', 'product', 'product_price',
    'service_recipe', 'combo', 'combo_item', 'combo_price', 'checklist_template',
    'service_order', 'service_order_item', 'order_assignment', 'order_status_event', 'order_photo', 'item_consumption',
    'sale', 'sale_line', 'payment', 'cash_session', 'cash_movement', 'document_series', 'electronic_document',
    'product_presentation', 'stock_balance', 'stock_movement', 'stock_transfer', 'stock_transfer_line',
    'supplier', 'customer_credit_line', 'account_receivable', 'attendance_event', 'shift', 'commission', 'commission_rule'
  ];
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.relname);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t.relname);
    -- Recreated every run so policy changes reach existing tables. NULLIF: a pooled session
    -- that set the GUC before reports '' (not NULL) once the transaction ends.
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t.relname);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid) WITH CHECK (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t.relname);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO lubriflow_app', t.relname);
  END LOOP;

  ALTER TABLE tenant ENABLE ROW LEVEL SECURITY;
  ALTER TABLE tenant FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS tenant_isolation ON tenant;
  CREATE POLICY tenant_isolation ON tenant
    USING (id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
  GRANT SELECT, INSERT, UPDATE ON tenant TO lubriflow_app; -- INSERT for the platform CLI; RLS still checks id

  -- Tables without tenant_id that the runtime still needs (none secret).
  IF to_regclass('public.__drizzle_migrations') IS NOT NULL THEN
    REVOKE ALL ON __drizzle_migrations FROM lubriflow_app;
  END IF;

  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r', 'v') LOOP
    BEGIN
      EXECUTE format('GRANT SELECT ON %I TO powersync_role', t.relname);
    EXCEPTION WHEN undefined_object THEN NULL; -- role absent in some environments
    END;
    IF t.relname = ANY (synced) AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables WHERE pubname = 'powersync' AND tablename = t.relname
    ) AND EXISTS (SELECT 1 FROM pg_class WHERE relname = t.relname AND relkind = 'r') THEN
      EXECUTE format('ALTER PUBLICATION powersync ADD TABLE %I', t.relname);
    END IF;
  END LOOP;
END $$;

-- Pre-tenant lookups (owned by lubriflow_definer, which bypasses RLS). Each returns the
-- minimum needed and is callable by the runtime role only.
GRANT USAGE, CREATE ON SCHEMA public TO lubriflow_definer; -- CREATE is required to own functions here
GRANT SELECT ON app_user, refresh_token, tenant TO lubriflow_definer;

CREATE OR REPLACE FUNCTION auth_find_user(p_email text)
RETURNS TABLE (id uuid, tenant_id uuid, password_hash text, active boolean, tenant_status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.id, u.tenant_id, u.password_hash, u.active, t.status
  FROM app_user u JOIN tenant t ON t.id = u.tenant_id
  WHERE u.email = lower(p_email)
$$;

CREATE OR REPLACE FUNCTION auth_find_refresh(p_hash text)
RETURNS TABLE (id uuid, tenant_id uuid, user_id uuid, device_id uuid, family_id uuid, expires_at timestamptz,
               used_at timestamptz, revoked_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT r.id, r.tenant_id, r.user_id, r.device_id, r.family_id, r.expires_at, r.used_at, r.revoked_at
  FROM refresh_token r WHERE r.token_hash = p_hash
$$;

ALTER FUNCTION auth_find_user(text) OWNER TO lubriflow_definer;
ALTER FUNCTION auth_find_refresh(text) OWNER TO lubriflow_definer;
REVOKE ALL ON FUNCTION auth_find_user(text), auth_find_refresh(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_find_user(text), auth_find_refresh(text) TO lubriflow_app;

-- Rate-limit fallback table: no tenant data, runtime role needs DML.
GRANT SELECT, INSERT, UPDATE, DELETE ON rate_limit_counter TO lubriflow_app;

-- Outbox dispatcher reads across tenants through these two functions only.
GRANT SELECT, UPDATE ON outbox TO lubriflow_definer;
CREATE OR REPLACE FUNCTION outbox_pending(p_limit int)
RETURNS TABLE (id uuid, tenant_id uuid, topic text, job_id text, payload jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id, o.tenant_id, o.topic, o.job_id, o.payload FROM outbox o
  WHERE o.dispatched_at IS NULL ORDER BY o.created_at LIMIT p_limit
$$;
CREATE OR REPLACE FUNCTION outbox_mark_dispatched(p_ids uuid[])
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  UPDATE outbox SET dispatched_at = now(), attempts = attempts + 1 WHERE id = ANY (p_ids)
$$;
CREATE OR REPLACE FUNCTION outbox_oldest_pending_age()
RETURNS interval LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT now() - min(created_at) FROM outbox WHERE dispatched_at IS NULL
$$;
ALTER FUNCTION outbox_pending(int) OWNER TO lubriflow_definer;
ALTER FUNCTION outbox_mark_dispatched(uuid[]) OWNER TO lubriflow_definer;
ALTER FUNCTION outbox_oldest_pending_age() OWNER TO lubriflow_definer;
REVOKE ALL ON FUNCTION outbox_pending(int), outbox_mark_dispatched(uuid[]), outbox_oldest_pending_age() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION outbox_pending(int), outbox_mark_dispatched(uuid[]), outbox_oldest_pending_age() TO lubriflow_app;

-- Public tracking (RN-018): resolves a token hash to its order without knowing the tenant.
GRANT SELECT ON service_order, service_order_item, order_photo, branch, tenant, vehicle, bay TO lubriflow_definer;
CREATE OR REPLACE FUNCTION tracking_find_order(p_hash text)
RETURNS TABLE (order_id uuid, tenant_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id, o.tenant_id FROM service_order o WHERE o.tracking_token_hash = p_hash
$$;
ALTER FUNCTION tracking_find_order(text) OWNER TO lubriflow_definer;
REVOKE ALL ON FUNCTION tracking_find_order(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tracking_find_order(text) TO lubriflow_app;

-- Orders outside the 30-day window (and closed) leave devices (supuesto OQ-007).
GRANT SELECT, UPDATE ON service_order, service_order_item, order_assignment, order_status_event, order_photo, item_consumption TO lubriflow_definer;
CREATE OR REPLACE FUNCTION orders_close_sync_window(p_days int)
RETURNS int LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  CREATE TEMP TABLE _old ON COMMIT DROP AS
    SELECT id FROM service_order
    WHERE sync_active AND status IN ('delivered', 'cancelled') AND updated_at < now() - make_interval(days => p_days);
  UPDATE service_order SET sync_active = false WHERE id IN (SELECT id FROM _old);
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE service_order_item SET sync_active = false WHERE order_id IN (SELECT id FROM _old);
  UPDATE order_assignment SET sync_active = false WHERE order_id IN (SELECT id FROM _old);
  UPDATE order_status_event SET sync_active = false WHERE order_id IN (SELECT id FROM _old);
  UPDATE order_photo SET sync_active = false WHERE order_id IN (SELECT id FROM _old);
  UPDATE item_consumption SET sync_active = false WHERE order_id IN (SELECT id FROM _old);
  RETURN n;
END $$;
ALTER FUNCTION orders_close_sync_window(int) OWNER TO lubriflow_definer;
REVOKE ALL ON FUNCTION orders_close_sync_window(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orders_close_sync_window(int) TO lubriflow_app;

-- SUNAT deadline monitor (supuesto OQ-013): pending documents across tenants close to the deadline.
GRANT SELECT ON electronic_document TO lubriflow_definer;
DROP FUNCTION IF EXISTS sunat_pending_documents();
CREATE FUNCTION sunat_pending_documents()
RETURNS TABLE (id uuid, tenant_id uuid, branch_id uuid, series text, number int, issue_ts timestamptz, sunat_status text, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.id, d.tenant_id, d.branch_id, d.series, d.number, d.issue_ts, d.sunat_status, d.updated_at
  FROM electronic_document d WHERE d.sunat_status IN ('queued', 'sending', 'error')
$$;
ALTER FUNCTION sunat_pending_documents() OWNER TO lubriflow_definer;
REVOKE ALL ON FUNCTION sunat_pending_documents() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sunat_pending_documents() TO lubriflow_app;
