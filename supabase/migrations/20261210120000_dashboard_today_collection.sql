-- Dashboard "Today's Collection" now counts the money actually taken today, the same rule as
-- get_gym_reports() and the Payments page.
--
-- Before, it summed amount + admission_fee of memberships whose start_date was today:
--   · dues collected later (Collect / Mark Paid, recorded in due_payments) never showed;
--   · the unpaid part of a sale (due_amount) was counted as collected, so adding dues payments on
--     top would have counted that money twice once it was paid;
--   · a renewal sold today that starts next month counted next month, not today;
--   · imported memberships (plans paid before joining GymFlow) counted as today's money, although
--     the JS fallback and lib/payments/import-membership.ts already excluded them.
--
-- Days are IST calendar days on created_at, as in get_gym_reports(). Only step 2 changed; the rest
-- of the function is unchanged. Idempotent (CREATE OR REPLACE keeps the existing grants).

CREATE OR REPLACE FUNCTION get_gym_dashboard(p_gym_id UUID, p_today DATE)
RETURNS JSON AS $$
DECLARE
  v_total_active INT;
  v_expiring_this_week INT;
  v_expired_count INT;
  v_today_attendance INT;
  v_today_collection NUMERIC;
  v_total_dues NUMERIC;
  v_expiring_members JSON;
BEGIN
  -- 1. Attendance today
  SELECT COUNT(*) INTO v_today_attendance
  FROM attendance
  WHERE gym_id = p_gym_id AND date = p_today;

  -- 2. Today's collection: what was paid at sale (plan + admission fee minus what was left as due)
  --    plus dues collected today. Imported memberships are stamped created_at = midnight UTC of
  --    start_date and are not money taken; keep in sync with lib/payments/import-membership.ts.
  SELECT
    COALESCE((
      SELECT SUM(ms.amount + ms.admission_fee - ms.due_amount)
      FROM memberships ms
      WHERE ms.gym_id = p_gym_id
        AND ms.created_at >= (p_today::timestamp AT TIME ZONE 'Asia/Kolkata')
        AND ms.created_at <  ((p_today + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
        AND NOT (
          ms.created_at = (ms.start_date::timestamp AT TIME ZONE 'UTC')
          AND EXISTS (SELECT 1 FROM members mb WHERE mb.id = ms.member_id AND mb.is_imported)
        )
    ), 0)
    + COALESCE((
      SELECT SUM(dp.amount)
      FROM due_payments dp
      WHERE dp.gym_id = p_gym_id
        AND dp.created_at >= (p_today::timestamp AT TIME ZONE 'Asia/Kolkata')
        AND dp.created_at <  ((p_today + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
    ), 0)
  INTO v_today_collection;

  -- 3. Total dues
  SELECT COALESCE(SUM(pending_amount), 0) INTO v_total_dues
  FROM members
  WHERE gym_id = p_gym_id AND pending_amount > 0;

  -- 4. Member Statuses & Expiring Members
  -- We use a CTE to get the latest membership for each member
  WITH latest_memberships AS (
    SELECT
      m.id AS member_id,
      m.name,
      m.phone,
      m.member_number,
      ms.end_date,
      ms.id AS membership_id,
      ROW_NUMBER() OVER (PARTITION BY m.id ORDER BY ms.created_at DESC) as rn
    FROM members m
    LEFT JOIN memberships ms ON ms.member_id = m.id
    WHERE m.gym_id = p_gym_id
  ),
  member_statuses AS (
    SELECT
      member_id,
      name,
      phone,
      member_number,
      end_date,
      CASE
        WHEN end_date IS NULL THEN 'expired'
        WHEN end_date < p_today THEN 'expired'
        WHEN end_date >= p_today AND end_date <= (p_today + INTERVAL '7 days')::DATE THEN 'expiring'
        ELSE 'active'
      END as status,
      (end_date - p_today) as days_remaining
    FROM latest_memberships
    WHERE rn = 1
  )
  SELECT
    COUNT(*) FILTER (WHERE status IN ('active', 'expiring'))::INT,
    COUNT(*) FILTER (WHERE status = 'expiring')::INT,
    COUNT(*) FILTER (WHERE status = 'expired')::INT,
    COALESCE(
      json_agg(
        json_build_object(
          'id', member_id,
          'name', name,
          'phone', phone,
          'member_number', member_number,
          'status', status,
          'days_remaining', days_remaining,
          'latest_membership', json_build_object('end_date', end_date)
        ) ORDER BY days_remaining ASC
      ) FILTER (WHERE status = 'expiring'),
      '[]'::json
    )
  INTO
    v_total_active,
    v_expiring_this_week,
    v_expired_count,
    v_expiring_members
  FROM member_statuses;

  RETURN json_build_object(
    'stats', json_build_object(
      'total_active', COALESCE(v_total_active, 0),
      'expiring_this_week', COALESCE(v_expiring_this_week, 0),
      'expired_count', COALESCE(v_expired_count, 0),
      'today_attendance', COALESCE(v_today_attendance, 0),
      'today_collection', COALESCE(v_today_collection, 0),
      'total_dues', COALESCE(v_total_dues, 0)
    ),
    'expiringMembers', v_expiring_members
  );
END;
$$ LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp;
