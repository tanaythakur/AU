-- 0008_multiple_admins.sql
-- Allow more than one admin. Replaces the "exactly one admin" rule from 0001.
-- Nothing else changes: only emails in admin_allowlist can become users (0002), the allow-list can be edited
-- only from the SQL editor, and every admin has the same full access. The audit log records who did what.
-- Safe to run more than once. No data is changed.

drop index if exists public.profiles_single_admin;
