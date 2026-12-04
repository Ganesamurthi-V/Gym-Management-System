-- Manual renewal approval computes its default dates under the member-row lock.
-- Idempotent: safe to run more than once. Run in the Supabase SQL editor BEFORE (or together with) the
-- app deploy whose approve route sends NULL dates; the old route always sends both dates, so running it
-- early is harmless.
--
-- Before: the approve route read the member's latest memberships.end_date without a lock and passed the
-- dates in. apply_razorpay_payment locks the member row and computes dates in SQL, so an online payment
-- and an owner approval landing together could both chain off the same end date and overlap.
-- Now: approve_member_renewal_request locks the same member row FOR UPDATE and, when p_start_date /
-- p_end_date are NULL, computes them exactly like apply_razorpay_payment (lib/renewal/dates.ts rule).
-- An explicit owner start date is still honoured. Signature and return type are unchanged, so
-- CREATE OR REPLACE keeps the existing grants.

CREATE OR REPLACE FUNCTION public.approve_member_renewal_request(
  p_request_id UUID,
  p_start_date DATE,
  p_end_date   DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_req           public.member_renewal_requests%ROWTYPE;
  v_membership_id UUID;
  v_today         DATE := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_latest        DATE;
  v_start         DATE := p_start_date;
  v_end           DATE := p_end_date;
BEGIN
  -- Ownership is part of the lookup: another gym's request is simply "not found".
  -- A due-payment request never creates a membership, so it is "not found" here too.
  SELECT r.* INTO v_req
    FROM public.member_renewal_requests r
    JOIN public.gyms g ON g.id = r.gym_id
   WHERE r.id = p_request_id AND g.owner_id = auth.uid() AND r.request_type = 'renewal'
     FOR UPDATE OF r;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NOT_FOUND';
  END IF;
  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NOT_PENDING';
  END IF;

  -- Same lock apply_razorpay_payment takes, so an online payment and this approval cannot both read
  -- the same latest end date and insert overlapping memberships.
  PERFORM 1
    FROM public.members m
   WHERE m.id = v_req.member_id AND m.gym_id = v_req.gym_id
     FOR UPDATE;

  -- Default dates (no owner override): a member still covered keeps every paid day (start the day
  -- after the latest end), a lapsed member starts today (IST). date + interval 'N months' clamps month
  -- ends exactly like date-fns addMonths.
  IF v_start IS NULL THEN
    SELECT max(ms.end_date) INTO v_latest
      FROM public.memberships ms
     WHERE ms.member_id = v_req.member_id AND ms.gym_id = v_req.gym_id;
    v_start := CASE WHEN v_latest IS NOT NULL AND v_latest >= v_today THEN v_latest + 1 ELSE v_today END;
  END IF;
  IF v_end IS NULL THEN
    v_end := (v_start + make_interval(months => v_req.months))::date;
  END IF;

  IF v_start IS NULL OR v_end IS NULL
     OR v_end < v_start
     OR v_end > (v_start + interval '25 months')::date THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_DATES';
  END IF;

  INSERT INTO public.memberships
    (member_id, gym_id, plan, category, start_date, end_date, amount, admission_fee, due_amount, payment_mode)
  VALUES
    (v_req.member_id, v_req.gym_id, v_req.duration, v_req.category, v_start, v_end,
     v_req.amount, 0, 0, 'upi')
  RETURNING id INTO v_membership_id;

  UPDATE public.member_renewal_requests
     SET status = 'approved', reviewed_at = now(), membership_id = v_membership_id
   WHERE id = v_req.id;

  INSERT INTO public.member_portal_activity (gym_id, member_id, activity, performed_by)
  VALUES (v_req.gym_id, v_req.member_id, 'membership_renewed', 'owner');

  RETURN v_membership_id;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_member_renewal_request(UUID, DATE, DATE)      FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_member_renewal_request(UUID, DATE, DATE)   TO authenticated;
