-- Runs once, as superuser, on the first start of the volume.
-- Dev-only passwords; production uses managed secrets.

CREATE ROLE lubriflow_migrator LOGIN PASSWORD 'lubriflow_migrator';           -- owns schema, runs migrations
CREATE ROLE lubriflow_app LOGIN PASSWORD 'lubriflow_app';                     -- API runtime, no BYPASSRLS
CREATE ROLE powersync_role WITH REPLICATION BYPASSRLS LOGIN PASSWORD 'powersync_role';
CREATE ROLE powersync_storage_user LOGIN PASSWORD 'powersync_storage';
-- Owns the few SECURITY DEFINER lookups that must run before the tenant is known
-- (login by email, refresh token, public tracking token). Cannot log in.
CREATE ROLE lubriflow_definer NOLOGIN BYPASSRLS;
GRANT lubriflow_definer TO lubriflow_migrator;

CREATE DATABASE lubriflow OWNER lubriflow_migrator;
CREATE DATABASE lubriflow_test OWNER lubriflow_migrator;
CREATE DATABASE powersync_storage OWNER powersync_storage_user;

\connect lubriflow
CREATE EXTENSION IF NOT EXISTS pgcrypto;
-- Tables are added to the publication by migrations.
CREATE PUBLICATION powersync;
ALTER PUBLICATION powersync OWNER TO lubriflow_migrator;
ALTER DEFAULT PRIVILEGES FOR ROLE lubriflow_migrator IN SCHEMA public GRANT SELECT ON TABLES TO powersync_role;
GRANT USAGE ON SCHEMA public TO lubriflow_app, powersync_role;

\connect lubriflow_test
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE PUBLICATION powersync;
ALTER PUBLICATION powersync OWNER TO lubriflow_migrator;
GRANT USAGE ON SCHEMA public TO lubriflow_app;
