-- Streaks: every check-in day counts, but a Saturday or Sunday off no longer breaks a streak or marks it as at risk.
-- Only a missed weekday (Monday to Friday) does. Used by the member app, the leaderboard, streak challenges and the
-- evening push. Run in the Supabase SQL editor; idempotent. Run it together with the deploy: the app applies the same
-- rule in lib/gamification/streak.ts for WhatsApp. Changes functions only, no data.

BEGIN;

-- The last day on which the next check-in still continues a streak that reached p_day: the next day, or Monday
-- when only a Saturday and Sunday lie between. Mirrored by streakNextDue() in lib/gamification/periods.ts.
-- No SET search_path: it would stop Postgres inlining this (5x slower per attendance row), and no table is read.
CREATE OR REPLACE FUNCTION public.streak_next_due(p_day DATE)
RETURNS DATE
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT p_day + CASE EXTRACT(ISODOW FROM p_day)::int WHEN 5 THEN 3 WHEN 6 THEN 2 ELSE 1 END;
$$;

REVOKE ALL ON FUNCTION public.streak_next_due(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.streak_next_due(DATE) TO service_role;

-- CREATE OR REPLACE keeps the existing privileges of the four functions below.
CREATE OR REPLACE FUNCTION public.members_streak_at_risk(p_gym_id UUID)
RETURNS TABLE (member_id UUID)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH t AS (
    SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS ist_today,
           ((now() - INTERVAL '5 hours') AT TIME ZONE 'Asia/Kolkata')::date AS gym_today
  ),
  days AS (
    SELECT DISTINCT
           a.member_id AS mid,
           CASE
             WHEN (a.created_at AT TIME ZONE 'Asia/Kolkata')::date = a.date
                  AND (a.created_at AT TIME ZONE 'Asia/Kolkata')::time < TIME '05:00'
             THEN CASE
                    WHEN NOT EXISTS (
                      SELECT 1 FROM public.attendance p
                       WHERE p.member_id = a.member_id
                         AND p.date = a.date - 1
                    )
                    THEN a.date - 1
                    ELSE a.date
                  END
             ELSE a.date
           END AS day
      FROM public.attendance a
     WHERE a.gym_id = p_gym_id
       AND EXISTS (SELECT 1 FROM public.member_push_subscriptions s WHERE s.member_id = a.member_id AND s.gym_id = p_gym_id)
  ),
  runs AS (
    SELECT s.mid, s.day, COUNT(*) FILTER (WHERE s.starts) OVER (PARTITION BY s.mid ORDER BY s.day) AS grp
      FROM (
        SELECT d.mid, d.day,
               (d.day <= public.streak_next_due(LAG(d.day) OVER (PARTITION BY d.mid ORDER BY d.day))) IS NOT TRUE AS starts
          FROM days d, t
         WHERE d.day <= t.ist_today
      ) s
  ),
  islands AS (
    SELECT r.mid, COUNT(*)::int AS len, MAX(r.day) AS last_day
      FROM runs r
     GROUP BY r.mid, r.grp
  ),
  cur AS (
    SELECT DISTINCT ON (i.mid) i.mid, i.len, i.last_day
      FROM islands i
     ORDER BY i.mid, i.last_day DESC
  )
  SELECT c.mid
    FROM cur c, t
   WHERE t.gym_today <= public.streak_next_due(c.last_day)
     AND c.last_day < t.ist_today
     AND EXTRACT(ISODOW FROM t.ist_today) < 6
     AND c.len >= 2;
$$;

CREATE OR REPLACE FUNCTION public.get_member_gamification()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid         UUID := auth.uid();
  v_member_id   UUID;
  v_gym_id      UUID;
  v_portal      BOOLEAN;
  v_visible     BOOLEAN;
  -- The real IST calendar date, and the date used to decide whether a streak
  -- is still alive (see RULES above).
  v_ist_today   DATE := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_gym_today   DATE := ((now() - INTERVAL '5 hours') AT TIME ZONE 'Asia/Kolkata')::date;
  -- settings
  v_enabled     BOOLEAN;
  v_xp_checkin  INT;
  v_xp_renewal  INT;
  v_xp_portal   INT;
  v_weekly_goal INT;
  v_multipliers JSONB;
  v_badge_rules JSONB;
  v_weekly_prize  TEXT;
  v_monthly_prize TEXT;
  -- results
  v_total_days  INT;
  v_d7          INT;
  v_d30         INT;
  v_checkin_xp  INT;
  v_longest     INT;
  v_cur_len     INT;
  v_last_day    DATE;
  v_streak      INT := 0;
  v_pending     BOOLEAN := false;
  v_memberships INT;
  v_morning     INT;
  v_xp          INT;
  v_event_xp    INT;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT m.id, m.gym_id, (m.portal_activated_at IS NOT NULL), m.show_on_leaderboard
    INTO v_member_id, v_gym_id, v_portal, v_visible
    FROM members m
   WHERE m.auth_user_id = v_uid
   LIMIT 1;

  IF v_member_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Member app is off for this member's gym (Free plan, lapsed or blocked
  -- subscription, or outside the trial's first members). Raised rather than
  -- returning NULL so the app can tell "blocked" from "not a member".
  IF NOT public.member_app_allowed() THEN
    RAISE EXCEPTION 'member_app_not_allowed' USING ERRCODE = '42501';
  END IF;

  -- LEFT JOIN from a one-row source so a gym with no settings row still yields
  -- a row of defaults (SELECT INTO on zero rows would null every variable).
  SELECT COALESCE(s.leaderboards_enabled, true),
         COALESCE(s.xp_per_checkin, 10),
         COALESCE(s.xp_per_renewal, 50),
         COALESCE(s.xp_portal_activation, 25),
         COALESCE(s.weekly_goal_days, 4),
         COALESCE(s.xp_multipliers, '[]'::jsonb),
         COALESCE(s.badge_rules, '{}'::jsonb),
         s.weekly_prize,
         s.monthly_prize
    INTO v_enabled, v_xp_checkin, v_xp_renewal, v_xp_portal, v_weekly_goal,
         v_multipliers, v_badge_rules, v_weekly_prize, v_monthly_prize
    FROM (SELECT 1) AS one
    LEFT JOIN gym_gamification_settings s ON s.gym_id = v_gym_id;

  WITH days AS (
    -- Effective day per row. The nested CASE guarantees the previous-day probe
    -- only runs for the rare row saved before 05:00 IST on its own date.
    SELECT DISTINCT
           CASE
             WHEN (a.created_at AT TIME ZONE 'Asia/Kolkata')::date = a.date
                  AND (a.created_at AT TIME ZONE 'Asia/Kolkata')::time < TIME '05:00'
             THEN CASE
                    WHEN NOT EXISTS (
                      SELECT 1 FROM attendance p
                       WHERE p.member_id = a.member_id
                         AND p.date = a.date - 1
                    )
                    THEN a.date - 1
                    ELSE a.date
                  END
             ELSE a.date
           END AS day
      FROM attendance a
     WHERE a.member_id = v_member_id
  ),
  runs AS (
    -- Gaps and islands: a run number that goes up at each day a weekday was
    -- missed before. Days after the real today (forward-dated by the owner)
    -- cannot be part of a streak.
    SELECT s.day, COUNT(*) FILTER (WHERE s.starts) OVER (ORDER BY s.day) AS grp
      FROM (
        SELECT d.day,
               (d.day <= public.streak_next_due(LAG(d.day) OVER (ORDER BY d.day))) IS NOT TRUE AS starts
          FROM days d
         WHERE d.day <= v_ist_today
      ) s
  ),
  islands AS (
    SELECT COUNT(*)::int AS len, MAX(r.day) AS last_day
      FROM runs r
     GROUP BY r.grp
  )
  SELECT
    (SELECT COUNT(*)::int FROM days),
    (SELECT COUNT(*)::int FROM days d WHERE d.day BETWEEN v_gym_today - 6  AND v_gym_today),
    (SELECT COUNT(*)::int FROM days d WHERE d.day BETWEEN v_gym_today - 29 AND v_gym_today),
    (SELECT COALESCE(ROUND(SUM(v_xp_checkin * public.gamification_day_factor(v_multipliers, d.day))), 0)::int
       FROM days d),
    (SELECT COALESCE(MAX(i.len), 0) FROM islands i),
    (SELECT i.len FROM islands i ORDER BY i.last_day DESC LIMIT 1),
    (SELECT MAX(i.last_day) FROM islands i)
  INTO v_total_days, v_d7, v_d30, v_checkin_xp, v_longest, v_cur_len, v_last_day;

  IF v_last_day IS NOT NULL AND v_gym_today <= public.streak_next_due(v_last_day) THEN
    v_streak  := v_cur_len;
    v_pending := v_last_day < v_ist_today AND EXTRACT(ISODOW FROM v_ist_today) < 6;
  END IF;

  SELECT COUNT(*)::int INTO v_memberships
    FROM memberships ms
   WHERE ms.member_id = v_member_id;

  -- Raw morning-session rows (not days): the "early bird" achievement counts
  -- sessions, and reading it here avoids the 6-month window of the member app's
  -- attendance query.
  SELECT COUNT(*)::int INTO v_morning
    FROM attendance a
   WHERE a.member_id = v_member_id
     AND a.session = 'morning';

  -- Bonus XP from completed gym events: a snapshot per completion, so editing
  -- an event later never changes what a member already earned.
  SELECT COALESCE(SUM(c.xp_awarded), 0)::int INTO v_event_xp
    FROM gym_event_completions c
   WHERE c.member_id = v_member_id;

  v_xp := v_checkin_xp
        + v_xp_renewal * v_memberships
        + (CASE WHEN v_portal THEN v_xp_portal ELSE 0 END)
        + v_event_xp;

  RETURN jsonb_build_object(
    'xp',                   v_xp,
    'event_xp',             v_event_xp,
    'level_xp_per_level',   300,
    'streak',               v_streak,
    'streak_pending',       v_pending,
    'longest_streak',       v_longest,
    'total_days',           v_total_days,
    'days_last_7',          v_d7,
    'days_last_30',         v_d30,
    'attended_today',       COALESCE(v_last_day = v_ist_today, false),
    'weekly_goal_days',     v_weekly_goal,
    'memberships',          v_memberships,
    'portal_activated',     v_portal,
    'leaderboards_enabled', v_enabled,
    'show_on_leaderboard',  v_visible,
    'total_morning',        v_morning,
    'badge_rules',          v_badge_rules,
    'weekly_prize',         v_weekly_prize,
    'monthly_prize',        v_monthly_prize,
    -- Legacy keys read by app/m/rewards/page.tsx. They now carry day counts
    -- (not session rows) over the rolling windows.
    'total_attendance',     v_total_days,
    'this_week',            v_d7,
    'this_month',           v_d30
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_gym_leaderboard(
  p_board TEXT DEFAULT 'week',
  p_limit INT  DEFAULT 50
)
RETURNS TABLE(
  member_id      UUID,
  display_name   TEXT,
  rank           INT,
  value          INT,
  xp             INT,
  streak         INT,
  streak_pending BOOLEAN,
  days_last_7    INT,
  days_last_30   INT,
  is_me          BOOLEAN,
  total_members  INT,
  total_days     INT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
-- ^ The OUT columns above are also PL/pgSQL variables; without the directive a
--   bare column of the same name inside the query is "ambiguous".
DECLARE
  v_uid         UUID := auth.uid();
  v_gym_id      UUID;
  v_me          UUID;
  v_is_owner    BOOLEAN := false;
  v_board       TEXT := COALESCE(p_board, 'week');
  v_limit       INT  := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_ist_today   DATE := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_gym_today   DATE := ((now() - INTERVAL '5 hours') AT TIME ZONE 'Asia/Kolkata')::date;
  v_enabled     BOOLEAN;
  v_xp_checkin  INT;
  v_xp_renewal  INT;
  v_xp_portal   INT;
  v_multipliers JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  IF v_board NOT IN ('week', 'month', 'streak', 'all') THEN
    RAISE EXCEPTION 'invalid leaderboard board: %', v_board USING ERRCODE = '22023';
  END IF;

  SELECT g.id INTO v_gym_id
    FROM gyms g
   WHERE g.owner_id = v_uid
   ORDER BY g.created_at
   LIMIT 1;

  IF v_gym_id IS NOT NULL THEN
    v_is_owner := true;
  ELSE
    SELECT m.id, m.gym_id INTO v_me, v_gym_id
      FROM members m
     WHERE m.auth_user_id = v_uid
     LIMIT 1;

    IF v_gym_id IS NULL THEN
      RETURN;
    END IF;

    -- Members only: owners preview their own board whatever the plan.
    IF NOT public.member_app_allowed() THEN
      RAISE EXCEPTION 'member_app_not_allowed' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT COALESCE(s.leaderboards_enabled, true),
         COALESCE(s.xp_per_checkin, 10),
         COALESCE(s.xp_per_renewal, 50),
         COALESCE(s.xp_portal_activation, 25),
         COALESCE(s.xp_multipliers, '[]'::jsonb)
    INTO v_enabled, v_xp_checkin, v_xp_renewal, v_xp_portal, v_multipliers
    FROM (SELECT 1) AS one
    LEFT JOIN gym_gamification_settings s ON s.gym_id = v_gym_id;

  IF NOT v_is_owner AND NOT v_enabled THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH days AS (
    -- Effective day per row; same expression as get_member_gamification().
    SELECT DISTINCT
           a.member_id AS mid,
           CASE
             WHEN (a.created_at AT TIME ZONE 'Asia/Kolkata')::date = a.date
                  AND (a.created_at AT TIME ZONE 'Asia/Kolkata')::time < TIME '05:00'
             THEN CASE
                    WHEN NOT EXISTS (
                      SELECT 1 FROM attendance p
                       WHERE p.member_id = a.member_id
                         AND p.date = a.date - 1
                    )
                    THEN a.date - 1
                    ELSE a.date
                  END
             ELSE a.date
           END AS day
      FROM attendance a
     WHERE a.gym_id = v_gym_id
  ),
  factors AS (
    -- The multiplier depends on the day only, so it is resolved once per
    -- distinct day in the gym instead of once per member-day.
    SELECT f.day, public.gamification_day_factor(v_multipliers, f.day) AS factor
      FROM (SELECT DISTINCT d.day FROM days d) f
  ),
  agg AS (
    SELECT d.mid,
           COUNT(*)::int AS tdays,
           (COUNT(*) FILTER (WHERE d.day BETWEEN v_gym_today - 6  AND v_gym_today))::int AS d7,
           (COUNT(*) FILTER (WHERE d.day BETWEEN v_gym_today - 29 AND v_gym_today))::int AS d30,
           SUM(v_xp_checkin * f.factor) AS checkin_xp
      FROM days d
      JOIN factors f ON f.day = d.day
     GROUP BY d.mid
  ),
  runs AS (
    -- Same runs as get_member_gamification(), per member.
    SELECT s.mid, s.day, COUNT(*) FILTER (WHERE s.starts) OVER (PARTITION BY s.mid ORDER BY s.day) AS grp
      FROM (
        SELECT d.mid, d.day,
               (d.day <= public.streak_next_due(LAG(d.day) OVER (PARTITION BY d.mid ORDER BY d.day))) IS NOT TRUE AS starts
          FROM days d
         WHERE d.day <= v_ist_today
      ) s
  ),
  islands AS (
    SELECT r.mid, COUNT(*)::int AS len, MAX(r.day) AS last_day
      FROM runs r
     GROUP BY r.mid, r.grp
  ),
  cur AS (
    -- The run that contains the member's most recent attended day.
    SELECT DISTINCT ON (i.mid) i.mid, i.len, i.last_day
      FROM islands i
     ORDER BY i.mid, i.last_day DESC
  ),
  ms AS (
    SELECT s.member_id AS mid, COUNT(*)::int AS cnt
      FROM memberships s
     WHERE s.gym_id = v_gym_id
     GROUP BY s.member_id
  ),
  evx AS (
    -- Bonus XP from completed gym events (see get_member_gamification()).
    SELECT c.member_id AS mid, SUM(c.xp_awarded)::int AS xp
      FROM gym_event_completions c
     WHERE c.gym_id = v_gym_id
     GROUP BY c.member_id
  ),
  stats AS (
    SELECT m.id   AS mid,
           m.name AS nm,
           m.show_on_leaderboard AS visible,
           COALESCE(m.id = v_me, false) AS me,
           COALESCE(a.tdays, 0) AS tdays,
           COALESCE(a.d7, 0)    AS d7,
           COALESCE(a.d30, 0)   AS d30,
           (ROUND(COALESCE(a.checkin_xp, 0))
              + v_xp_renewal * COALESCE(ms.cnt, 0)
              + (CASE WHEN m.portal_activated_at IS NOT NULL THEN v_xp_portal ELSE 0 END)
              + COALESCE(ev.xp, 0)
           )::int AS xp_total,
           (CASE WHEN v_gym_today <= public.streak_next_due(c.last_day) THEN c.len ELSE 0 END)::int AS cur_streak,
           COALESCE(v_gym_today <= public.streak_next_due(c.last_day) AND c.last_day < v_ist_today
                    AND EXTRACT(ISODOW FROM v_ist_today) < 6, false) AS pending
      FROM members m
      LEFT JOIN agg a ON a.mid = m.id
      LEFT JOIN cur c ON c.mid = m.id
      LEFT JOIN ms    ON ms.mid = m.id
      LEFT JOIN evx ev ON ev.mid = m.id
     WHERE m.gym_id = v_gym_id
  ),
  valued AS (
    SELECT st.*,
           (CASE v_board
              WHEN 'week'   THEN st.d7
              WHEN 'month'  THEN st.d30
              WHEN 'streak' THEN st.cur_streak
              ELSE st.xp_total
            END)::int AS val
      FROM stats st
  ),
  eligible AS (
    SELECT v.*
      FROM valued v
     WHERE (v_is_owner OR v.visible OR v.me)
       AND (v.val > 0 OR v.me)
  ),
  ranked AS (
    SELECT e.*,
           (RANK()       OVER (ORDER BY e.val DESC, e.nm ASC))::int        AS rnk,
           -- RANK can tie; the cut-off needs a strict position.
           (ROW_NUMBER() OVER (ORDER BY e.val DESC, e.nm ASC, e.mid))::int AS pos,
           (COUNT(*)     OVER ())::int                                     AS total
      FROM eligible e
  )
  SELECT (CASE WHEN v_is_owner OR r.me THEN r.mid ELSE NULL END)::uuid,
         (CASE WHEN v_is_owner THEN btrim(r.nm) ELSE public.gamification_mask_name(r.nm) END)::text,
         r.rnk,
         r.val,
         r.xp_total,
         r.cur_streak,
         r.pending,
         r.d7,
         r.d30,
         r.me,
         r.total,
         r.tdays
    FROM ranked r
   WHERE r.pos <= v_limit OR r.me
   ORDER BY r.pos;
END;
$$;

CREATE OR REPLACE FUNCTION public.gym_event_progress(
  p_member_id   UUID,
  p_goal_type   TEXT,
  p_start       DATE,
  p_end         DATE,
  p_min_minutes INT,
  p_session     TEXT
)
RETURNS INT
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  WITH rws AS (
    -- An effective day is a.date or a.date - 1, so the scan needs one extra day
    -- at the top of the window.
    SELECT a.session,
           a.check_out_time,
           a.created_at,
           CASE
             WHEN (a.created_at AT TIME ZONE 'Asia/Kolkata')::date = a.date
                  AND (a.created_at AT TIME ZONE 'Asia/Kolkata')::time < TIME '05:00'
             THEN CASE
                    WHEN NOT EXISTS (
                      SELECT 1 FROM attendance p
                       WHERE p.member_id = a.member_id
                         AND p.date = a.date - 1
                    )
                    THEN a.date - 1
                    ELSE a.date
                  END
             ELSE a.date
           END AS day
      FROM attendance a
     WHERE a.member_id = p_member_id
       AND a.date BETWEEN p_start AND p_end + 1
  ),
  dys AS (
    SELECT DISTINCT r.day
      FROM rws r
     WHERE r.day BETWEEN p_start AND LEAST(p_end, (now() AT TIME ZONE 'Asia/Kolkata')::date)
       AND (p_goal_type = 'streak_days' OR p_session IS NULL OR r.session = p_session)
       AND (p_goal_type <> 'long_sessions'
            OR (r.check_out_time IS NOT NULL
                AND p_min_minutes IS NOT NULL
                AND r.check_out_time - r.created_at >= p_min_minutes * INTERVAL '1 minute'))
  ),
  runs AS (
    -- Same runs as get_member_gamification().
    SELECT COUNT(*) FILTER (WHERE s.starts) OVER (ORDER BY s.day) AS grp
      FROM (
        SELECT d.day,
               (d.day <= public.streak_next_due(LAG(d.day) OVER (ORDER BY d.day))) IS NOT TRUE AS starts
          FROM dys d
      ) s
  )
  SELECT (CASE
            WHEN p_goal_type = 'streak_days'
            THEN COALESCE((SELECT MAX(c.len) FROM (SELECT COUNT(*) AS len FROM runs GROUP BY grp) c), 0)
            ELSE (SELECT COUNT(*) FROM dys)
          END)::int;
$$;

COMMIT;
