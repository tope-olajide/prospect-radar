-- Run as the migration/owner role after neon-runtime-role-grants.sql.
-- Result 1: required application privileges missing from pr_runtime (must be empty).
-- Result 2: extra privileges on the application tables (must be empty).
-- Result 3: migration reads, alias writes and schema creation must all be false;
--           the separate "missing" result already proves alias SELECT is present.

WITH expected(table_name, privilege_name) AS (
  VALUES
    ('users', 'SELECT'), ('users', 'INSERT'), ('users', 'UPDATE'),
    ('workspace_memberships', 'SELECT'), ('workspace_memberships', 'INSERT'),
    ('sessions', 'SELECT'), ('sessions', 'INSERT'), ('sessions', 'UPDATE'),
    ('auth_tokens', 'SELECT'), ('auth_tokens', 'INSERT'), ('auth_tokens', 'UPDATE'),
    ('auth_throttle', 'SELECT'), ('auth_throttle', 'INSERT'),
    ('auth_throttle', 'UPDATE'), ('auth_throttle', 'DELETE'),
    ('workspaces', 'SELECT'), ('workspaces', 'INSERT'), ('workspaces', 'UPDATE'),
    ('profiles', 'SELECT'), ('profiles', 'INSERT'), ('profiles', 'UPDATE'),
    ('profile_facts', 'SELECT'), ('profile_facts', 'INSERT'),
    ('profile_facts', 'UPDATE'),
    ('legacy_aliases', 'SELECT'),
    ('onboarding_state', 'SELECT'), ('onboarding_state', 'INSERT'),
    ('onboarding_state', 'UPDATE'),
    ('tracks', 'SELECT'), ('tracks', 'INSERT'), ('tracks', 'UPDATE')
),
actual AS (
  SELECT t.table_name, p.privilege_name
    FROM (VALUES
      ('users'), ('workspace_memberships'), ('sessions'), ('auth_tokens'),
      ('auth_throttle'), ('workspaces'), ('profiles'), ('profile_facts'),
      ('legacy_aliases'), ('onboarding_state'), ('tracks')
    ) AS t(table_name)
    CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'))
      AS p(privilege_name)
   WHERE has_table_privilege(
     'pr_runtime', format('public.%I', t.table_name), p.privilege_name
   )
)
SELECT e.table_name, e.privilege_name
  FROM expected e
  LEFT JOIN actual a USING (table_name, privilege_name)
 WHERE a.table_name IS NULL
 ORDER BY e.table_name, e.privilege_name;

WITH expected(table_name, privilege_name) AS (
  VALUES
    ('users', 'SELECT'), ('users', 'INSERT'), ('users', 'UPDATE'),
    ('workspace_memberships', 'SELECT'), ('workspace_memberships', 'INSERT'),
    ('sessions', 'SELECT'), ('sessions', 'INSERT'), ('sessions', 'UPDATE'),
    ('auth_tokens', 'SELECT'), ('auth_tokens', 'INSERT'), ('auth_tokens', 'UPDATE'),
    ('auth_throttle', 'SELECT'), ('auth_throttle', 'INSERT'),
    ('auth_throttle', 'UPDATE'), ('auth_throttle', 'DELETE'),
    ('workspaces', 'SELECT'), ('workspaces', 'INSERT'), ('workspaces', 'UPDATE'),
    ('profiles', 'SELECT'), ('profiles', 'INSERT'), ('profiles', 'UPDATE'),
    ('profile_facts', 'SELECT'), ('profile_facts', 'INSERT'),
    ('profile_facts', 'UPDATE'),
    ('legacy_aliases', 'SELECT'),
    ('onboarding_state', 'SELECT'), ('onboarding_state', 'INSERT'),
    ('onboarding_state', 'UPDATE'),
    ('tracks', 'SELECT'), ('tracks', 'INSERT'), ('tracks', 'UPDATE')
),
actual AS (
  SELECT t.table_name, p.privilege_name
    FROM (VALUES
      ('users'), ('workspace_memberships'), ('sessions'), ('auth_tokens'),
      ('auth_throttle'), ('workspaces'), ('profiles'), ('profile_facts'),
      ('legacy_aliases'), ('onboarding_state'), ('tracks')
    ) AS t(table_name)
    CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'))
      AS p(privilege_name)
   WHERE has_table_privilege(
     'pr_runtime', format('public.%I', t.table_name), p.privilege_name
   )
)
SELECT a.table_name, a.privilege_name
  FROM actual a
  LEFT JOIN expected e USING (table_name, privilege_name)
 WHERE e.table_name IS NULL
 ORDER BY a.table_name, a.privilege_name;

SELECT
  has_table_privilege('pr_runtime', 'public.postgres_migrations', 'SELECT')
    AS can_read_migrations,
  has_table_privilege('pr_runtime', 'public.legacy_aliases', 'INSERT')
    AS can_insert_legacy_aliases,
  has_table_privilege('pr_runtime', 'public.legacy_aliases', 'UPDATE')
    AS can_update_legacy_aliases,
  has_table_privilege('pr_runtime', 'public.legacy_aliases', 'DELETE')
    AS can_delete_legacy_aliases,
  has_schema_privilege('pr_runtime', 'public', 'CREATE')
    AS can_create_in_public;
