-- Recovery codes for two-step sign-in.
--
-- Supabase Auth has no recovery codes for app accounts, so La Forge keeps
-- its own: ten single-use codes, shown once when two-step is turned on,
-- for the day the authenticator app is lost. Only the mfa-recovery edge
-- function touches them, with the service role; no app role can read or
-- write these tables. A code is stored as the SHA-256 of its 80 random
-- bits, never as typed.
--
-- Using a code turns two-step off (the function deletes the account's
-- factors) and signs out the account's other sessions: Supabase can't
-- raise a session to aal2 without a factor, so that is how a code lets
-- the account back in. The person then sets two-step up again.

CREATE TABLE public.mfa_recovery_codes (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  code_hash  text NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, code_hash)
);

-- Wrong codes, so guessing is slow: five per account per 15 minutes.
CREATE TABLE public.mfa_recovery_attempts (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mfa_recovery_attempts_user_at ON public.mfa_recovery_attempts (user_id, at);

ALTER TABLE public.mfa_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mfa_recovery_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mfa_recovery_codes, public.mfa_recovery_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mfa_recovery_codes, public.mfa_recovery_attempts TO service_role;

-- No permissive policies, so app roles see nothing. The restrictive
-- mfa_required policy still goes on, as on every table with row security,
-- so the coverage check (20261201000000) holds for these too.
CREATE POLICY mfa_required ON public.mfa_recovery_codes AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.mfa_satisfied())) WITH CHECK ((SELECT public.mfa_satisfied()));
CREATE POLICY mfa_required ON public.mfa_recovery_attempts AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.mfa_satisfied())) WITH CHECK ((SELECT public.mfa_satisfied()));

-- Spends one code, atomically, so two requests can't both use it.
-- Returns 'ok', 'wrong' or 'limited'. A wrong code is counted; a used
-- code counts as wrong, and so does a code made before p_since (the start
-- of the account's current two-step setup), so turning two-step off and on
-- again retires the old codes.
CREATE OR REPLACE FUNCTION public.use_mfa_recovery_code(p_user uuid, p_hash text, p_since timestamptz)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  spent bigint;
BEGIN
  -- One caller at a time per account, so the limit can't be raced.
  PERFORM pg_advisory_xact_lock(hashtextextended('mfa_recovery:' || p_user::text, 0));

  DELETE FROM public.mfa_recovery_attempts
  WHERE user_id = p_user AND at < now() - interval '1 day';

  IF (SELECT count(*) FROM public.mfa_recovery_attempts
      WHERE user_id = p_user AND at > now() - interval '15 minutes') >= 5 THEN
    RETURN 'limited';
  END IF;

  UPDATE public.mfa_recovery_codes
  SET used_at = now()
  WHERE user_id = p_user AND code_hash = p_hash AND used_at IS NULL AND created_at >= p_since
  RETURNING id INTO spent;

  IF spent IS NULL THEN
    INSERT INTO public.mfa_recovery_attempts (user_id) VALUES (p_user);
    RETURN 'wrong';
  END IF;
  RETURN 'ok';
END;
$$;

REVOKE ALL ON FUNCTION public.use_mfa_recovery_code(uuid, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.use_mfa_recovery_code(uuid, text, timestamptz) TO service_role;

DO $check$
DECLARE
  r text;
  t text;
  priv text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH t IN ARRAY ARRAY['public.mfa_recovery_codes', 'public.mfa_recovery_attempts'] LOOP
      FOREACH priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
        IF has_table_privilege(r, t, priv) THEN
          RAISE EXCEPTION '% can % on %', r, priv, t;
        END IF;
      END LOOP;
    END LOOP;
    IF has_function_privilege(r, 'public.use_mfa_recovery_code(uuid, text, timestamptz)', 'EXECUTE') THEN
      RAISE EXCEPTION '% can call use_mfa_recovery_code', r;
    END IF;
  END LOOP;
END
$check$;
