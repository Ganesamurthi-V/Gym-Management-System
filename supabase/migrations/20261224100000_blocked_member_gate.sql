-- A member the owner blocked (members.portal_suspended) was refused only at login: a phone that
-- was already signed in kept reading and writing member data. member_app_allowed() gates every
-- member policy and RPC, so the check goes there. Rest of the function is unchanged.
-- Safe to run before or after the deploy, and more than once.

CREATE OR REPLACE FUNCTION public.member_app_allowed()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member_id UUID;
  v_gym_id    UUID;
  v_suspended BOOLEAN;
  v_plan      TEXT;
  v_active    BOOLEAN;
  v_status    TEXT;
  v_sub_end   TIMESTAMPTZ;
  v_trial_end TIMESTAMPTZ;
BEGIN
  SELECT m.id, m.gym_id, m.portal_suspended INTO v_member_id, v_gym_id, v_suspended
    FROM public.members m
   WHERE m.auth_user_id = auth.uid()
   LIMIT 1;

  -- The owner blocked this member: a session opened before that must stop working too.
  IF v_member_id IS NULL OR v_suspended THEN
    RETURN false;
  END IF;

  SELECT g.plan_type, g.is_active, g.subscription_status, g.subscription_ends_at, g.trial_ends_at
    INTO v_plan, v_active, v_status, v_sub_end, v_trial_end
    FROM public.gyms g
   WHERE g.id = v_gym_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_plan = 'free' OR v_active IS NOT TRUE THEN
    RETURN false;
  END IF;

  IF v_status IS NOT NULL THEN
    IF v_status IN ('cancelled', 'suspended', 'expired') THEN
      RETURN false;
    END IF;
    -- The cron may not have flipped a lapsed row yet; NULL end = lifetime.
    IF v_status = 'active' AND v_sub_end IS NOT NULL AND v_sub_end <= now() THEN
      RETURN false;
    END IF;
    IF v_status = 'trial' AND (v_trial_end IS NULL OR v_trial_end <= now()) THEN
      RETURN false;
    END IF;
    IF v_status NOT IN ('trial', 'active') THEN
      RETURN false;
    END IF;
  END IF;

  IF v_plan = 'trial' AND NOT EXISTS (
    SELECT 1
      FROM (SELECT m.id
              FROM public.members m
             WHERE m.gym_id = v_gym_id
             ORDER BY m.created_at, m.id
             LIMIT public.plan_member_limit()) first_members
     WHERE first_members.id = v_member_id
  ) THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.member_app_allowed()    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.member_app_allowed() TO authenticated;
