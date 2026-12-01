-- Two-step sign-in, enforced by the database.
--
-- La Forge lets an account turn on an authenticator app (Supabase TOTP).
-- The app then asks for a code after every sign-in, but until now the
-- database answered an aal1 session (password only) as fully as an aal2
-- one, so the password alone still reached the account's data through
-- the API. From here, an account with a verified factor needs an aal2
-- session for every row it reads or writes. Accounts without two-step are
-- unchanged.
--
-- One restrictive policy per table with row security, added in a loop so
-- no table is missed: a restrictive policy is ANDed with the permissive
-- ones, so it only ever narrows what they already allow. A table created
-- later needs the same policy; the check at the bottom fails this
-- migration if any table with row security lacks it, and re-running the
-- loop in a later migration covers new tables.
--
-- is_admin() also requires the code, so every admin RPC and admin policy
-- that asks it does too.

CREATE OR REPLACE FUNCTION public.mfa_satisfied()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      OR NOT EXISTS (
        SELECT 1 FROM auth.mfa_factors f
        WHERE f.user_id = auth.uid() AND f.status = 'verified'
      );
$$;

COMMENT ON FUNCTION public.mfa_satisfied() IS
  'True unless the caller has a verified MFA factor and this session has not given its code (aal1).';

REVOKE ALL ON FUNCTION public.mfa_satisfied() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mfa_satisfied() TO authenticated, service_role;

DO $loop$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND c.relrowsecurity
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS mfa_required ON public.%I', t.relname);
    EXECUTE format(
      'CREATE POLICY mfa_required ON public.%I AS RESTRICTIVE FOR ALL TO authenticated '
      'USING ((SELECT public.mfa_satisfied())) WITH CHECK ((SELECT public.mfa_satisfied()))',
      t.relname
    );
  END LOOP;
END
$loop$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.mfa_satisfied()
     AND COALESCE((SELECT p.is_admin FROM public.profiles p WHERE p.id = auth.uid()), false);
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

DO $check$
DECLARE
  missing text;
BEGIN
  SELECT string_agg(c.relname, ', ') INTO missing
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND c.relrowsecurity
    AND NOT EXISTS (
      SELECT 1 FROM pg_policy p
      WHERE p.polrelid = c.oid AND p.polname = 'mfa_required' AND NOT p.polpermissive
    );
  ASSERT missing IS NULL, 'tables with row security but no mfa_required policy: ' || missing;
  ASSERT has_function_privilege('anon', 'public.mfa_satisfied()'::regprocedure, 'EXECUTE') IS FALSE,
    'anon can run mfa_satisfied()';
END
$check$;
