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
-- is_admin() also requires the code, so every admin RPC that asks it does too.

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

-- Every signed-in query now runs mfa_satisfied(), which reads auth.mfa_factors
-- as this migration's owner. If that read were refused, every signed-in user
-- would be locked out, so check it the way a signed-in user meets it: as
-- authenticated, on an aal1 session, for an account without two-step (who
-- must still see their profile) and, when there is one, an account with it
-- (who must not). The test runs in a subtransaction that is rolled back.
DO $smoke$
DECLARE
  v_plain    uuid;
  v_mfa      uuid;
  v_ok       boolean;
  v_seen     integer;
  v_mfa_seen integer;
BEGIN
  SELECT p.id INTO v_plain FROM public.profiles p
  WHERE NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p.id AND f.status = 'verified')
  LIMIT 1;
  SELECT f.user_id INTO v_mfa FROM auth.mfa_factors f
  JOIN public.profiles p ON p.id = f.user_id
  WHERE f.status = 'verified' LIMIT 1;

  IF v_plain IS NULL THEN
    RAISE NOTICE 'require_mfa_code smoke skipped: no profile without two-step to test';
    RETURN;
  END IF;

  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_plain, 'role', 'authenticated', 'aal', 'aal1')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    IF current_user <> 'authenticated' OR auth.uid() IS DISTINCT FROM v_plain THEN
      RAISE EXCEPTION 'smoke setup failed: current_user=%, auth.uid()=%', current_user, auth.uid();
    END IF;
    v_ok := public.mfa_satisfied();
    SELECT count(*) INTO v_seen FROM public.profiles WHERE id = v_plain;

    IF v_mfa IS NOT NULL THEN
      PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mfa, 'role', 'authenticated', 'aal', 'aal1')::text, true);
      SELECT count(*) INTO v_mfa_seen FROM public.profiles WHERE id = v_mfa;
    END IF;

    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'require_mfa_code smoke done';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM <> 'require_mfa_code smoke done' THEN RAISE; END IF;
  END;

  ASSERT v_ok IS TRUE, 'mfa_satisfied() is false for an account without two-step';
  ASSERT v_seen = 1, 'an account without two-step cannot read its own profile';
  ASSERT v_mfa IS NULL OR v_mfa_seen = 0, 'an aal1 session still reads the profile of an account with two-step';
END
$smoke$;
