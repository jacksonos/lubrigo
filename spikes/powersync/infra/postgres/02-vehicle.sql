-- Vehicle table for the S6 sizing test. Mounted in initdb; can also be applied by hand.
\connect lubriflow_spike

CREATE TABLE IF NOT EXISTS vehicle (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES tenant(id),
  plate        text NOT NULL,
  vehicle_type text NOT NULL,
  make         text NOT NULL,
  model        text NOT NULL,
  year         int  NOT NULL,
  last_km      int  NOT NULL,
  UNIQUE (tenant_id, plate)
);
ALTER TABLE vehicle ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicle FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON vehicle;
CREATE POLICY tenant_isolation ON vehicle USING (tenant_id = current_setting('app.tenant_id', true)::uuid);
GRANT SELECT, INSERT, UPDATE ON vehicle TO spike_app;
GRANT SELECT ON vehicle TO powersync_role;
ALTER PUBLICATION powersync ADD TABLE vehicle;
