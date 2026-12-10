-- Owner paywall in the database (idempotent; safe to run twice).
-- Folded into supabase-schema.sql in the matching sections. Run in the Supabase SQL editor.
-- Does NOT depend on new app code, so it may go out before, with or after the deploy
-- (the one companion change, app/api/account/delete-data using the admin client for its members
-- delete, is needed only so that route keeps working for a lapsed gym once this is applied).
-- Rollback: re-run the previous definitions of the policies and functions listed below
-- (git history of supabase-schema.sql); owner_gym_writable() itself can stay.
--
-- Why: the paywall was enforced only in withAuth. The repo is open source, so an owner whose
-- gym has lapsed or been deactivated can take the anon key and write through PostgREST or an
-- owner RPC with their own JWT. Owner INSERT/UPDATE/DELETE policies and owner write RPCs now
-- require public.owner_gym_writable(gym_id). SELECT policies are unchanged (reads stay open).
--
-- Left writable for a lapsed owner on purpose (their routes use the user token and are
-- allowWhenExpired / lapsed-reachable): gyms (own row, privileged columns guarded by trigger),
-- subscription_requests (paying), support_tickets and admin_messages (support stays reachable),
-- owner_feedback_prompts (feedback-prompt route), and the owner_switch_to_free and
-- record_owner_activity RPCs.
--
-- Parity cases (plan, status, is_active, trial_ends_at, subscription_ends_at -> writable).
-- The same table is asserted against gymIsWritable() in __tests__/security/ownerPaywallSchema.test.ts.
--   trial,   trial,     true,  now+3d,  null        -> true
--   trial,   trial,     true,  now-1d,  null        -> false  (trial lapsed, cron not yet run)
--   trial,   trial,     true,  null,    null        -> false  (NULL trial end counts as expired)
--   paid,    active,    true,  null,    now+30d     -> true
--   paid,    active,    true,  null,    now-1d      -> false  (lapsed, cron not yet run)
--   paid,    active,    true,  null,    null        -> true   (lifetime)
--   free,    active,    true,  null,    null        -> true
--   paid,    expired,   true,  null,    now+30d     -> false
--   paid,    cancelled, true,  null,    now+30d     -> false
--   paid,    suspended, true,  null,    now+30d     -> false
--   paid,    <unknown>, true,  null,    now+30d     -> false
--   paid,    NULL,      true,  null,    null        -> true   (legacy row)
--   paid,    active,    false, null,    now+30d     -> false  (deactivated)
--   paid,    active,    NULL,  null,    now+30d     -> true   (gymIsWritable: is_active !== false)
--   no such gym, or owner_id <> auth.uid()          -> false

-- ── owner_gym_writable: may the signed-in owner WRITE this gym's data? ──
-- The database copy of the paywall's read-only rule (withAuth -> gymIsWritable in
-- lib/subscription-utils.ts), so an owner whose gym has lapsed or been deactivated cannot
-- keep writing by calling PostgREST or an owner RPC with their own JWT and the public anon
-- key. Owner INSERT/UPDATE/DELETE policies and owner write RPCs call it; SELECT policies
-- never do (a lapsed owner can still read and pay). The caller must own the gym, so it
-- also stands in for the old "gyms.owner_id = auth.uid()" test.
-- MUST stay in step with computeSubscriptionState().isExpired:
--   cancelled / suspended / expired / any unknown status  -> not writable
--   NULL status (legacy)                                  -> writable
--   active: NULL subscription_ends_at (lifetime) or end > now()
--   trial:  trial_ends_at present and > now()  (NULL end counts as expired)
-- plus is_active IS NOT FALSE (gymIsWritable's "is_active !== false"; member_app_allowed
-- is stricter and treats NULL is_active as blocked). SECURITY DEFINER so the gyms lookup
-- does not depend on the caller's column grants; takes the gym id only to ask about it,
-- the owner comes from auth.uid().
CREATE OR REPLACE FUNCTION public.owner_gym_writable(p_gym_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.gyms g
     WHERE g.id = p_gym_id
       AND g.owner_id = auth.uid()
       AND g.is_active IS NOT FALSE
       AND (
         g.subscription_status IS NULL
         OR (g.subscription_status = 'active'
             AND (g.subscription_ends_at IS NULL OR g.subscription_ends_at > now()))
         OR (g.subscription_status = 'trial'
             AND g.trial_ends_at IS NOT NULL AND g.trial_ends_at > now())
       )
  )
$$;

REVOKE ALL ON FUNCTION public.owner_gym_writable(UUID)    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_gym_writable(UUID) TO authenticated;

-- ── Owner write policies: ownership AND writable (SELECT policies unchanged) ──

DROP POLICY IF EXISTS "Gym owners can insert attendance" ON attendance;
CREATE POLICY "Gym owners can insert attendance"
  ON attendance FOR INSERT
  WITH CHECK (public.owner_gym_writable(attendance.gym_id));

DROP POLICY IF EXISTS "Gym owners can delete attendance" ON attendance;
CREATE POLICY "Gym owners can delete attendance"
  ON attendance FOR DELETE
  USING (public.owner_gym_writable(attendance.gym_id));

DROP POLICY IF EXISTS "Gym owners can update attendance" ON attendance;
CREATE POLICY "Gym owners can update attendance"
  ON attendance FOR UPDATE
  USING (
    public.owner_gym_writable(attendance.gym_id)
  )
  WITH CHECK (
    public.owner_gym_writable(attendance.gym_id)
  );

-- Older databases named two of these with an underscore ("due_payments"). Permissive policies are OR-ed,
-- so a leftover ungated one would keep the table writable for a lapsed gym: drop both spellings.
DROP POLICY IF EXISTS "Gym owners can insert due_payments" ON due_payments;
DROP POLICY IF EXISTS "Gym owners can delete due_payments" ON due_payments;
DROP POLICY IF EXISTS "Gym owners can update due_payments" ON due_payments;
DROP POLICY IF EXISTS "Gym owners can insert due payments" ON due_payments;
CREATE POLICY "Gym owners can insert due payments"
  ON due_payments FOR INSERT
  WITH CHECK (public.owner_gym_writable(due_payments.gym_id));

DROP POLICY IF EXISTS "Gym owners can update due payments" ON due_payments;
CREATE POLICY "Gym owners can update due payments"
  ON due_payments FOR UPDATE
  USING (public.owner_gym_writable(due_payments.gym_id))
  WITH CHECK (public.owner_gym_writable(due_payments.gym_id));

DROP POLICY IF EXISTS "Gym owners can delete due payments" ON due_payments;
CREATE POLICY "Gym owners can delete due payments"
  ON due_payments FOR DELETE
  USING (public.owner_gym_writable(due_payments.gym_id));

DROP POLICY IF EXISTS "Gym owners can insert gamification awards" ON gamification_awards;
CREATE POLICY "Gym owners can insert gamification awards"
  ON gamification_awards FOR INSERT
  WITH CHECK (public.owner_gym_writable(gamification_awards.gym_id));

DROP POLICY IF EXISTS "Gym owners can delete gamification awards" ON gamification_awards;
CREATE POLICY "Gym owners can delete gamification awards"
  ON gamification_awards FOR DELETE
  USING (public.owner_gym_writable(gamification_awards.gym_id));

DROP POLICY IF EXISTS "Owner can insert own gamification settings" ON gym_gamification_settings;
CREATE POLICY "Owner can insert own gamification settings"
  ON gym_gamification_settings FOR INSERT
  WITH CHECK (public.owner_gym_writable(gym_id));

DROP POLICY IF EXISTS "Owner can update own gamification settings" ON gym_gamification_settings;
CREATE POLICY "Owner can update own gamification settings"
  ON gym_gamification_settings FOR UPDATE
  USING (public.owner_gym_writable(gym_id))
  WITH CHECK (public.owner_gym_writable(gym_id));

DROP POLICY IF EXISTS "Owner can insert own ai audit" ON ai_connector_audit;
CREATE POLICY "Owner can insert own ai audit"
  ON ai_connector_audit FOR INSERT
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND public.owner_gym_writable(gym_id)
  );

DROP POLICY IF EXISTS "Owner can insert own ai previews" ON ai_action_previews;
CREATE POLICY "Owner can insert own ai previews"
  ON ai_action_previews FOR INSERT
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND public.owner_gym_writable(gym_id)
  );

DROP POLICY IF EXISTS "Owner can update own ai previews" ON ai_action_previews;
CREATE POLICY "Owner can update own ai previews"
  ON ai_action_previews FOR UPDATE
  USING (
    user_id = (SELECT auth.uid())
    AND public.owner_gym_writable(gym_id)
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND public.owner_gym_writable(gym_id)
  );

DROP POLICY IF EXISTS "Owner can insert own gym events" ON gym_events;
CREATE POLICY "Owner can insert own gym events"
  ON gym_events FOR INSERT
  WITH CHECK (public.owner_gym_writable(gym_id));

DROP POLICY IF EXISTS "Owner can update own gym events" ON gym_events;
CREATE POLICY "Owner can update own gym events"
  ON gym_events FOR UPDATE
  USING (public.owner_gym_writable(gym_id))
  WITH CHECK (public.owner_gym_writable(gym_id));

DROP POLICY IF EXISTS "Owner can delete own gym events" ON gym_events;
CREATE POLICY "Owner can delete own gym events"
  ON gym_events FOR DELETE
  USING (public.owner_gym_writable(gym_id));

DROP POLICY IF EXISTS "Owner can update own event completions" ON gym_event_completions;
CREATE POLICY "Owner can update own event completions"
  ON gym_event_completions FOR UPDATE
  USING (public.owner_gym_writable(gym_id))
  WITH CHECK (public.owner_gym_writable(gym_id));

DROP POLICY IF EXISTS "Owner can insert own gym notices" ON gym_notices;
CREATE POLICY "Owner can insert own gym notices"
  ON gym_notices FOR INSERT
  WITH CHECK (public.owner_gym_writable(gym_notices.gym_id));

DROP POLICY IF EXISTS "Owner can update own gym notices" ON gym_notices;
CREATE POLICY "Owner can update own gym notices"
  ON gym_notices FOR UPDATE
  USING (public.owner_gym_writable(gym_notices.gym_id))
  WITH CHECK (public.owner_gym_writable(gym_notices.gym_id));

DROP POLICY IF EXISTS "Owner can delete own gym notices" ON gym_notices;
CREATE POLICY "Owner can delete own gym notices"
  ON gym_notices FOR DELETE
  USING (public.owner_gym_writable(gym_notices.gym_id));

DROP POLICY IF EXISTS "Owner can upsert own plan prices" ON gym_plan_prices;
CREATE POLICY "Owner can upsert own plan prices"
  ON gym_plan_prices FOR INSERT
  WITH CHECK (public.owner_gym_writable(gym_id));

DROP POLICY IF EXISTS "Owner can update own plan prices" ON gym_plan_prices;
CREATE POLICY "Owner can update own plan prices"
  ON gym_plan_prices FOR UPDATE
  USING (public.owner_gym_writable(gym_id))
  WITH CHECK (public.owner_gym_writable(gym_id));

DROP POLICY IF EXISTS "Gym owners can insert their UPI config" ON gym_upi_config;
CREATE POLICY "Gym owners can insert their UPI config"
  ON gym_upi_config FOR INSERT
  WITH CHECK (
    public.owner_gym_writable(gym_upi_config.gym_id)
  );

DROP POLICY IF EXISTS "Gym owners can update their UPI config" ON gym_upi_config;
CREATE POLICY "Gym owners can update their UPI config"
  ON gym_upi_config FOR UPDATE
  USING (
    public.owner_gym_writable(gym_upi_config.gym_id)
  )
  WITH CHECK (
    public.owner_gym_writable(gym_upi_config.gym_id)
  );

DROP POLICY IF EXISTS "Gym owners can delete their UPI config" ON gym_upi_config;
CREATE POLICY "Gym owners can delete their UPI config"
  ON gym_upi_config FOR DELETE
  USING (
    public.owner_gym_writable(gym_upi_config.gym_id)
  );

DROP POLICY IF EXISTS "Gym owners can insert inventory" ON inventory;
CREATE POLICY "Gym owners can insert inventory"
  ON inventory FOR INSERT
  WITH CHECK (public.owner_gym_writable(inventory.gym_id));

DROP POLICY IF EXISTS "Gym owners can update inventory" ON inventory;
CREATE POLICY "Gym owners can update inventory"
  ON inventory FOR UPDATE
  USING (public.owner_gym_writable(inventory.gym_id))
  WITH CHECK (public.owner_gym_writable(inventory.gym_id));

DROP POLICY IF EXISTS "Gym owners can delete inventory" ON inventory;
CREATE POLICY "Gym owners can delete inventory"
  ON inventory FOR DELETE
  USING (public.owner_gym_writable(inventory.gym_id));

DROP POLICY IF EXISTS "Gym owners can insert inventory sales" ON inventory_sales;
CREATE POLICY "Gym owners can insert inventory sales"
  ON inventory_sales FOR INSERT
  WITH CHECK (public.owner_gym_writable(inventory_sales.gym_id));

DROP POLICY IF EXISTS "Gym owners can delete inventory sales" ON inventory_sales;
CREATE POLICY "Gym owners can delete inventory sales"
  ON inventory_sales FOR DELETE
  USING (public.owner_gym_writable(inventory_sales.gym_id));

DROP POLICY IF EXISTS "Gym owners can update inventory sales" ON inventory_sales;
CREATE POLICY "Gym owners can update inventory sales"
  ON inventory_sales FOR UPDATE
  USING (public.owner_gym_writable(inventory_sales.gym_id))
  WITH CHECK (public.owner_gym_writable(inventory_sales.gym_id));

-- inventory_units only exists where supabase/migrations/add_inventory_units_table.sql was applied.
DO $$
BEGIN
  IF to_regclass('public.inventory_units') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "Gym owners can insert inventory units" ON public.inventory_units';
    EXECUTE 'CREATE POLICY "Gym owners can insert inventory units" ON public.inventory_units FOR INSERT
               WITH CHECK (public.owner_gym_writable(inventory_units.gym_id))';
    EXECUTE 'DROP POLICY IF EXISTS "Gym owners can update inventory units" ON public.inventory_units';
    EXECUTE 'CREATE POLICY "Gym owners can update inventory units" ON public.inventory_units FOR UPDATE
               USING (public.owner_gym_writable(inventory_units.gym_id))
               WITH CHECK (public.owner_gym_writable(inventory_units.gym_id))';
    EXECUTE 'DROP POLICY IF EXISTS "Gym owners can delete inventory units" ON public.inventory_units';
    EXECUTE 'CREATE POLICY "Gym owners can delete inventory units" ON public.inventory_units FOR DELETE
               USING (public.owner_gym_writable(inventory_units.gym_id))';
  END IF;
END $$;

DROP POLICY IF EXISTS "Gym owners can insert portal activity" ON member_portal_activity;
CREATE POLICY "Gym owners can insert portal activity"
  ON member_portal_activity FOR INSERT
  WITH CHECK (public.owner_gym_writable(member_portal_activity.gym_id));

DROP POLICY IF EXISTS "Gym owners can insert members" ON members;
CREATE POLICY "Gym owners can insert members"
  ON members FOR INSERT
  WITH CHECK (public.owner_gym_writable(members.gym_id));

DROP POLICY IF EXISTS "Gym owners can update members" ON members;
CREATE POLICY "Gym owners can update members"
  ON members FOR UPDATE
  USING (public.owner_gym_writable(members.gym_id))
  WITH CHECK (public.owner_gym_writable(members.gym_id));

DROP POLICY IF EXISTS "Gym owners can delete members" ON members;
CREATE POLICY "Gym owners can delete members"
  ON members FOR DELETE
  USING (public.owner_gym_writable(members.gym_id));

DROP POLICY IF EXISTS "Gym owners can insert memberships" ON memberships;
CREATE POLICY "Gym owners can insert memberships"
  ON memberships FOR INSERT
  WITH CHECK (public.owner_gym_writable(memberships.gym_id));

DROP POLICY IF EXISTS "Gym owners can update memberships" ON memberships;
CREATE POLICY "Gym owners can update memberships"
  ON memberships FOR UPDATE
  USING (public.owner_gym_writable(memberships.gym_id))
  WITH CHECK (public.owner_gym_writable(memberships.gym_id));

DROP POLICY IF EXISTS "Gym owners can delete memberships" ON memberships;
CREATE POLICY "Gym owners can delete memberships"
  ON memberships FOR DELETE
  USING (public.owner_gym_writable(memberships.gym_id));

DROP POLICY IF EXISTS "Gym owners can insert devices" ON attendance_devices;
CREATE POLICY "Gym owners can insert devices" ON attendance_devices FOR INSERT
  WITH CHECK (public.owner_gym_writable(attendance_devices.gym_id));

DROP POLICY IF EXISTS "Gym owners can update devices" ON attendance_devices;
CREATE POLICY "Gym owners can update devices" ON attendance_devices FOR UPDATE
  USING (public.owner_gym_writable(attendance_devices.gym_id))
  WITH CHECK (public.owner_gym_writable(attendance_devices.gym_id));

DROP POLICY IF EXISTS "Gym owners can delete devices" ON attendance_devices;
CREATE POLICY "Gym owners can delete devices" ON attendance_devices FOR DELETE
  USING (public.owner_gym_writable(attendance_devices.gym_id));

DROP POLICY IF EXISTS "Gym owners can insert device users" ON device_user_map;
CREATE POLICY "Gym owners can insert device users" ON device_user_map FOR INSERT
  WITH CHECK (public.owner_gym_writable(device_user_map.gym_id));

DROP POLICY IF EXISTS "Gym owners can update device users" ON device_user_map;
CREATE POLICY "Gym owners can update device users" ON device_user_map FOR UPDATE
  USING (public.owner_gym_writable(device_user_map.gym_id))
  WITH CHECK (public.owner_gym_writable(device_user_map.gym_id));

DROP POLICY IF EXISTS "Gym owners can delete device users" ON device_user_map;
CREATE POLICY "Gym owners can delete device users" ON device_user_map FOR DELETE
  USING (public.owner_gym_writable(device_user_map.gym_id));

DROP POLICY IF EXISTS "Gym owners can insert program assignments" ON public.program_assignments;
CREATE POLICY "Gym owners can insert program assignments"
  ON public.program_assignments FOR INSERT
  WITH CHECK (public.owner_gym_writable(program_assignments.gym_id));

DROP POLICY IF EXISTS "Gym owners can delete program assignments" ON public.program_assignments;
CREATE POLICY "Gym owners can delete program assignments"
  ON public.program_assignments FOR DELETE
  USING (public.owner_gym_writable(program_assignments.gym_id));

DROP POLICY IF EXISTS whatsapp_messages_insert_policy ON whatsapp_messages;
CREATE POLICY whatsapp_messages_insert_policy ON whatsapp_messages
  FOR INSERT
  WITH CHECK (
    public.owner_gym_writable(gym_id)
  );

DROP POLICY IF EXISTS whatsapp_messages_update_policy ON whatsapp_messages;
CREATE POLICY whatsapp_messages_update_policy ON whatsapp_messages
  FOR UPDATE
  USING (
    public.owner_gym_writable(gym_id)
  )
  WITH CHECK (
    public.owner_gym_writable(gym_id)
  );

DROP POLICY IF EXISTS "Gym owners can insert programs" ON workout_programs;
CREATE POLICY "Gym owners can insert programs"
  ON workout_programs FOR INSERT
  WITH CHECK (
    public.owner_gym_writable(workout_programs.gym_id)
  );

DROP POLICY IF EXISTS "Gym owners can update programs" ON workout_programs;
CREATE POLICY "Gym owners can update programs"
  ON workout_programs FOR UPDATE
  USING (
    public.owner_gym_writable(workout_programs.gym_id)
  )
  WITH CHECK (
    public.owner_gym_writable(workout_programs.gym_id)
  );

DROP POLICY IF EXISTS "Gym owners can delete programs" ON workout_programs;
CREATE POLICY "Gym owners can delete programs"
  ON workout_programs FOR DELETE
  USING (
    public.owner_gym_writable(workout_programs.gym_id)
  );

-- ── Owner write RPCs: check inside, because SECURITY DEFINER bypasses RLS ──
-- Definitions are unchanged except for the SUBSCRIPTION_REQUIRED check; signatures and grants are kept.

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
  IF NOT public.owner_gym_writable(v_req.gym_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SUBSCRIPTION_REQUIRED';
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

CREATE OR REPLACE FUNCTION public.approve_member_due_payment_request(
  p_request_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_req            public.member_renewal_requests%ROWTYPE;
  v_pending        INTEGER;
  v_collect        INTEGER;
  v_due_payment_id UUID;
BEGIN
  SELECT r.* INTO v_req
    FROM public.member_renewal_requests r
    JOIN public.gyms g ON g.id = r.gym_id
   WHERE r.id = p_request_id AND g.owner_id = auth.uid() AND r.request_type = 'due'
     FOR UPDATE OF r;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NOT_FOUND';
  END IF;
  IF NOT public.owner_gym_writable(v_req.gym_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SUBSCRIPTION_REQUIRED';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NOT_PENDING';
  END IF;

  -- Lock the balance so a concurrent Collect cannot subtract from the same starting value.
  SELECT m.pending_amount INTO v_pending
    FROM public.members m
   WHERE m.id = v_req.member_id AND m.gym_id = v_req.gym_id
     FOR UPDATE;

  v_collect := LEAST(v_req.amount, COALESCE(v_pending, 0));
  IF v_collect <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NOTHING_DUE';
  END IF;

  UPDATE public.members
     SET pending_amount = v_pending - v_collect
   WHERE id = v_req.member_id AND gym_id = v_req.gym_id;

  INSERT INTO public.due_payments (gym_id, member_id, amount, payment_mode)
  VALUES (v_req.gym_id, v_req.member_id, v_collect, 'upi')
  RETURNING id INTO v_due_payment_id;

  UPDATE public.member_renewal_requests
     SET status = 'approved', reviewed_at = now(), due_payment_id = v_due_payment_id
   WHERE id = v_req.id;

  RETURN jsonb_build_object('collected', v_collect, 'newPending', v_pending - v_collect);
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_member_renewal_request(
  p_request_id UUID,
  p_reason     TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_req    public.member_renewal_requests%ROWTYPE;
  v_reason TEXT := btrim(COALESCE(p_reason, ''));
BEGIN
  IF char_length(v_reason) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_REASON';
  END IF;

  SELECT r.* INTO v_req
    FROM public.member_renewal_requests r
    JOIN public.gyms g ON g.id = r.gym_id
   WHERE r.id = p_request_id AND g.owner_id = auth.uid()
     FOR UPDATE OF r;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NOT_FOUND';
  END IF;
  IF NOT public.owner_gym_writable(v_req.gym_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SUBSCRIPTION_REQUIRED';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NOT_PENDING';
  END IF;

  UPDATE public.member_renewal_requests
     SET status = 'rejected', reject_reason = v_reason, reviewed_at = now()
   WHERE id = v_req.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.evaluate_gym_events(p_event_id UUID)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ev    gym_events%ROWTYPE;
  v_owner UUID;
  v_n     INT := 0;
BEGIN
  SELECT e.* INTO v_ev FROM gym_events e WHERE e.id = p_event_id;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  SELECT g.owner_id INTO v_owner FROM gyms g WHERE g.id = v_ev.gym_id;
  IF auth.uid() IS NULL OR v_owner IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;

  IF NOT public.owner_gym_writable(v_ev.gym_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SUBSCRIPTION_REQUIRED';
  END IF;

  IF NOT v_ev.is_active OR v_ev.start_date > (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
    RETURN 0;
  END IF;

  INSERT INTO gym_event_completions (gym_id, event_id, member_id, xp_awarded, reward_text)
  SELECT v_ev.gym_id, v_ev.id, m.id, v_ev.reward_xp, v_ev.reward_text
    FROM members m
   WHERE m.gym_id = v_ev.gym_id
     AND public.gym_event_progress(
           m.id, v_ev.goal_type, v_ev.start_date, v_ev.end_date,
           v_ev.min_session_minutes, v_ev.session_filter
         ) >= v_ev.goal_target
  ON CONFLICT (event_id, member_id) DO NOTHING;

  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

CREATE OR REPLACE FUNCTION increment_inventory_stock(p_inventory_id UUID, amount INTEGER)
RETURNS VOID AS $$
DECLARE
  v_gym_id UUID;
BEGIN
  SELECT gym_id INTO v_gym_id FROM inventory WHERE id = p_inventory_id;
  IF NOT EXISTS (SELECT 1 FROM gyms WHERE id = v_gym_id AND owner_id = auth.uid()) THEN
    RAISE EXCEPTION 'Access denied';
  END IF;

  IF NOT public.owner_gym_writable(v_gym_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SUBSCRIPTION_REQUIRED';
  END IF;

  UPDATE inventory
  SET initial_stock = GREATEST(0, initial_stock + amount),
      updated_at = NOW()
  WHERE id = p_inventory_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION sell_inventory_item(
  p_inventory_id UUID,
  p_quantity     INTEGER,
  p_unit_price   NUMERIC,
  p_payment_mode TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_product  inventory%ROWTYPE;
  v_price    NUMERIC;
  v_total    NUMERIC;
  v_mode     TEXT;
  v_sale_id  UUID;
BEGIN
  IF p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'INVALID_QUANTITY';
  END IF;

  v_mode := CASE WHEN p_payment_mode IN ('cash', 'upi', 'card') THEN p_payment_mode ELSE 'cash' END;

  -- Lock the product row so concurrent sells serialize and cannot oversell.
  SELECT * INTO v_product FROM inventory WHERE id = p_inventory_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND';
  END IF;

  -- Re-verify ownership inside the definer function.
  IF NOT EXISTS (SELECT 1 FROM gyms WHERE id = v_product.gym_id AND owner_id = auth.uid()) THEN
    RAISE EXCEPTION 'ACCESS_DENIED';
  END IF;

  IF NOT public.owner_gym_writable(v_product.gym_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SUBSCRIPTION_REQUIRED';
  END IF;

  IF v_product.initial_stock < p_quantity THEN
    RAISE EXCEPTION 'INSUFFICIENT_STOCK:%', v_product.initial_stock;
  END IF;

  v_price := COALESCE(p_unit_price, v_product.selling_price);
  v_total := v_price * p_quantity;

  INSERT INTO inventory_sales (
    gym_id, inventory_id, product_name, variant_name,
    quantity, unit_price, total_price, payment_mode
  ) VALUES (
    v_product.gym_id, p_inventory_id, v_product.product_name, v_product.variant_name,
    p_quantity, v_price, v_total, v_mode
  )
  RETURNING id INTO v_sale_id;

  UPDATE inventory
  SET initial_stock = initial_stock - p_quantity,
      updated_at = NOW()
  WHERE id = p_inventory_id;

  RETURN jsonb_build_object(
    'sale_id',         v_sale_id,
    'product_name',    v_product.product_name,
    'quantity',        p_quantity,
    'total_price',     v_total,
    'remaining_stock', v_product.initial_stock - p_quantity
  );
END;
$$;
