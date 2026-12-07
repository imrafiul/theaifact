-- Phase 1, Task 08, Stage 2 close-out: revoke the default PUBLIC
-- EXECUTE grant on the freeze guard function.
--
-- Finding 1 (Stage 2 acceptance report,
-- docs/PHASE-1-TASK-08-STAGE-2-ADMIN-AND-FREEZE.md): migration 00
-- created public.catalog_write_freeze_guard() but never revoked the
-- default PUBLIC EXECUTE grant, so every role, including
-- backup_reader, could execute it. Migration 01 revoked PUBLIC
-- EXECUTE on is_admin(); migration 00 has no equivalent line.
--
-- Why REVOKE only, with no GRANT to authenticated: the isolated
-- PostgreSQL 17.12 test (Task 08 Stage 2 close-out, evidence dir
-- task08-stage2-closeout-2026-12-05/isolated-trigger-permission-test.sh)
-- proved a role that performs DML on a table does NOT need EXECUTE
-- on a SECURITY DEFINER BEFORE trigger function for the trigger to
-- fire. A writer role with SELECT/INSERT/UPDATE/DELETE on the table
-- and NO EXECUTE on the guard inserted, updated, and deleted
-- successfully while the flag was off, and was refused by the guard
-- exception while the flag was on. A role with no table privileges
-- was still refused at the table, so the trigger grants no write
-- access. No role needs an EXECUTE grant for the trigger to work,
-- so the correction is a bare REVOKE. The function owner (postgres)
-- keeps EXECUTE implicitly.
--
-- Apply AFTER migration 00, in the SQL Editor, as the Stage 2
-- close-out step. Future installations and restorations must apply
-- it after 00. The guard keeps working exactly as before: it fires
-- on every catalog write and refuses writes only while the flag is
-- 'on'.
--
-- Rollback: 00b-catalog-write-freeze-guard-revoke-public-execute-rollback.sql
-- in supabase/migrations-rollback/ (re-grants EXECUTE to PUBLIC).

begin;
revoke execute on function public.catalog_write_freeze_guard() from public;
commit;
