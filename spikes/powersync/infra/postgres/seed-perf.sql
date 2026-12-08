-- S6 sizing data for tenant A: 20k vehicles and 90 days of orders (~60/day) in branch A1.
-- Run with: pnpm seed:perf
\connect lubriflow_spike

INSERT INTO vehicle (id, tenant_id, plate, vehicle_type, make, model, year, last_km)
SELECT gen_random_uuid(), '0193a000-0000-7000-8000-00000000000a',
       'P' || lpad(g::text, 5, '0'),
       (ARRAY['car','suv','pickup','moto'])[1 + g % 4],
       (ARRAY['Toyota','Hyundai','Kia','Nissan','Chevrolet'])[1 + g % 5],
       'Modelo ' || (g % 40), 2005 + g % 20, 10000 + (g * 37) % 190000
FROM generate_series(1, 20000) g
ON CONFLICT DO NOTHING;

INSERT INTO service_order (id, tenant_id, branch_id, plate, status, created_at, updated_at)
SELECT gen_random_uuid(), '0193a000-0000-7000-8000-00000000000a', '0193a000-0000-7000-8000-0000000000a1',
       'P' || lpad((1 + (g * 7919) % 20000)::text, 5, '0'), 'delivered',
       now() - make_interval(mins => g * 24), now() - make_interval(mins => g * 24)
FROM generate_series(1, 5400) g;
