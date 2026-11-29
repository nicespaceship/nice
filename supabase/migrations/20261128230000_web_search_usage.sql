-- A per-user count of web searches, which only the server can touch.
--
-- browser-proxy searches the web through the Brave Search API, which bills
-- each query, so each user gets a share per hour and per day. The count
-- lives here, not in audit_log: users must not be able to delete or edit
-- what limits them, and a burst of parallel requests must not slip past a
-- read-then-write check. take_web_search bumps both windows in one
-- statement each (INSERT … ON CONFLICT … RETURNING), so every request sees
-- its own increment, and says whether the search may go ahead.
--
-- No row-level policy grants anything, and anon and authenticated lose
-- every privilege, so only service_role (the edge function) reaches the
-- table and the function.

CREATE TABLE IF NOT EXISTS public.web_search_usage (
  user_id      uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind         text        NOT NULL CHECK (kind IN ('hour', 'day')),
  window_start timestamptz NOT NULL,
  count        integer     NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, kind, window_start)
);

ALTER TABLE public.web_search_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.web_search_usage FROM PUBLIC, anon, authenticated;

-- Counts this search against the user's hour and day, and returns whether
-- both are still within their limits. A search refused for the hour counts
-- only against the hour, so hammering the limit never frees it but can't
-- use up the day either. Windows older than two days go.
CREATE OR REPLACE FUNCTION public.take_web_search(p_user uuid, p_per_hour integer, p_per_day integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  hour_count integer;
  day_count  integer;
BEGIN
  INSERT INTO public.web_search_usage AS u (user_id, kind, window_start, count)
  VALUES (p_user, 'hour', date_trunc('hour', now()), 1)
  ON CONFLICT (user_id, kind, window_start) DO UPDATE SET count = u.count + 1
  RETURNING u.count INTO hour_count;

  -- Over the hour: refuse without touching the day, so retrying against
  -- the hour limit can't use up the day.
  IF hour_count > p_per_hour THEN
    RETURN false;
  END IF;

  INSERT INTO public.web_search_usage AS u (user_id, kind, window_start, count)
  VALUES (p_user, 'day', date_trunc('day', now()), 1)
  ON CONFLICT (user_id, kind, window_start) DO UPDATE SET count = u.count + 1
  RETURNING u.count INTO day_count;

  DELETE FROM public.web_search_usage
  WHERE user_id = p_user AND window_start < now() - interval '2 days';

  RETURN day_count <= p_per_day;
END;
$$;

REVOKE ALL ON FUNCTION public.take_web_search(uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.take_web_search(uuid, integer, integer) TO service_role;
