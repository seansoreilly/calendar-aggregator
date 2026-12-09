-- 007_rls_and_function_grants.sql
--
-- MANUAL APPLY ONLY: the repository owner (Sean) applies this migration by hand.
-- Agents and automated tooling must NOT apply it to any database.
--
-- Defence in depth for the shared Supabase project (anon key is public).
--
-- Production state checked 2026-12-09 (read-only):
--   - RLS already enabled on collections; only a service_role policy exists.
--   - anon/authenticated hold no table grants (005 revoked them).
--   - The 001 helper functions do NOT exist in production (schema drift), so
--     006 and the original 007 (unguarded REVOKE EXECUTE) would fail there.
--   - anon and authenticated still hold USAGE on the schema: the real gap.
--
-- Every statement below is idempotent and safe on that state:
--   1. Ensure RLS is enabled (no-op if already on). With no anon policy,
--      anon/authenticated see zero rows even if a grant is re-added.
--   2. Revoke any table privileges from anon/authenticated (no-op today).
--   3. Revoke EXECUTE on the helper functions only if they exist.
--   4. Revoke schema USAGE from anon/authenticated so the schema is not
--      reachable through the Data API with the public key.
-- service_role bypasses RLS and keeps its USAGE, so the app is unaffected.
-- Rollback: GRANT USAGE ON SCHEMA calendar_aggregator TO anon, authenticated;

BEGIN;

ALTER TABLE calendar_aggregator.collections ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE calendar_aggregator.collections FROM anon, authenticated;

DO $$
BEGIN
  IF to_regprocedure('calendar_aggregator.update_updated_at_column()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION calendar_aggregator.update_updated_at_column()
      FROM PUBLIC, anon, authenticated;
  END IF;
  IF to_regprocedure('calendar_aggregator.validate_calendar_sources(jsonb)') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION calendar_aggregator.validate_calendar_sources(jsonb)
      FROM PUBLIC, anon, authenticated;
  END IF;
END
$$;

REVOKE USAGE ON SCHEMA calendar_aggregator FROM anon, authenticated;

COMMIT;

-- Verify after applying (expected: true, false, false, unchanged app behaviour):
--   select (select relrowsecurity from pg_class
--             where oid = 'calendar_aggregator.collections'::regclass) as rls_on,
--          has_schema_privilege('anon', 'calendar_aggregator', 'USAGE') as anon_usage,
--          has_schema_privilege('authenticated', 'calendar_aggregator', 'USAGE') as auth_usage;
--   then: curl https://www.calendar-aggregator.online/api/health  -> supabase healthy
