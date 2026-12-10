-- Security audit hardening (idempotent; safe to run twice).
-- Folded into supabase-schema.sql in the matching sections. Run in the Supabase SQL editor.
-- Does not need to go out with a deploy, except the 23505 handling in
-- app/api/subscription/request/route.ts expects the unique index below.

-- ACC-1: owners delete their own gym through the user-token client (app/api/account/delete-gym).
DROP POLICY IF EXISTS "Users can delete their own gym" ON public.gyms;
CREATE POLICY "Users can delete their own gym"
  ON public.gyms FOR DELETE
  USING (owner_id = (SELECT auth.uid()));

-- PAY-3: one pending subscription request per gym (the route's check-then-insert can be raced).
-- Fails if a gym already has two pending rows: resolve those first.
CREATE UNIQUE INDEX IF NOT EXISTS subscription_requests_one_pending_per_gym
  ON public.subscription_requests (gym_id) WHERE status = 'pending';

-- RLS-2: owners may set ai_action_previews.used_at once (NULL -> now), never reset it.
CREATE OR REPLACE FUNCTION public.guard_ai_action_previews_used_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF public.is_trusted_db_caller() THEN RETURN NEW; END IF;
  IF OLD.used_at IS NULL AND NEW.used_at IS NOT NULL THEN
    NEW.used_at := now();
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'ai_action_previews: used_at can only be set once'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.guard_ai_action_previews_used_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_ai_action_previews_used_at ON public.ai_action_previews;
CREATE TRIGGER trg_guard_ai_action_previews_used_at
  BEFORE UPDATE ON public.ai_action_previews
  FOR EACH ROW EXECUTE FUNCTION public.guard_ai_action_previews_used_at();

-- PAY-5: manual renewal proof refuses while an online Razorpay renewal is open.
-- Signature unchanged, so CREATE OR REPLACE keeps the existing grants.
CREATE OR REPLACE FUNCTION public.create_member_renewal_request(
  p_plan_key       TEXT,
  p_proof_path     TEXT,
  p_transaction_id TEXT DEFAULT NULL,
  p_notes          TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member_id UUID;
  v_gym_id    UUID;
  v_plans     JSONB;
  v_plan      JSONB;
  v_id        UUID;
BEGIN
  SELECT m.id, m.gym_id INTO v_member_id, v_gym_id
    FROM public.members m
   WHERE m.auth_user_id = auth.uid()
   LIMIT 1;
  IF v_member_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NOT_MEMBER';
  END IF;

  IF NOT public.member_app_allowed() THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'MEMBER_APP_BLOCKED';
  END IF;

  IF p_proof_path IS NULL
     OR char_length(p_proof_path) NOT BETWEEN 1 AND 300
     OR p_proof_path NOT LIKE v_gym_id::text || '/' || v_member_id::text || '/%'
     OR p_proof_path LIKE '%..%' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_PROOF';
  END IF;
  IF char_length(COALESCE(p_transaction_id, '')) > 100 OR char_length(COALESCE(p_notes, '')) > 500 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_TEXT';
  END IF;

  v_plans := public.renewal_plan_options(v_gym_id);
  IF jsonb_array_length(v_plans) = 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NO_PLANS';
  END IF;

  SELECT p INTO v_plan FROM jsonb_array_elements(v_plans) p WHERE p->>'key' = p_plan_key LIMIT 1;
  IF v_plan IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_PLAN';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.gym_upi_config u WHERE u.gym_id = v_gym_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NO_UPI';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.member_renewal_requests r
     WHERE r.member_id = v_member_id AND r.status = 'pending' AND r.request_type = 'renewal'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ALREADY_PENDING';
  END IF;

  -- Mirror of the guard in the online checkout: an open Razorpay order for the same renewal
  -- plus an approved manual proof would extend the membership twice for one thing. Same windows
  -- the checkout uses: it reuses a created order for 1 hour and treats a draft as in flight for 1 minute.
  IF EXISTS (
    SELECT 1 FROM public.razorpay_payment_attempts a
     WHERE a.member_id = v_member_id AND a.kind = 'renewal'
       AND (
         (a.status = 'created' AND a.razorpay_order_id IS NOT NULL AND a.created_at > now() - interval '1 hour')
         OR (a.status = 'draft' AND a.created_at > now() - interval '1 minute')
       )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ONLINE_PAYMENT_OPEN';
  END IF;

  BEGIN
    INSERT INTO public.member_renewal_requests
      (gym_id, member_id, request_type, plan_name, duration, months, category, amount, proof_path, transaction_id, notes)
    VALUES
      (v_gym_id, v_member_id, 'renewal', v_plan->>'name', v_plan->>'duration', (v_plan->>'months')::int,
       v_plan->>'category', (v_plan->>'price')::int, p_proof_path,
       NULLIF(btrim(p_transaction_id), ''), NULLIF(btrim(p_notes), ''))
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    -- Two taps racing past the check above: the partial unique index is the real guard.
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ALREADY_PENDING';
  END;

  RETURN v_id;
END;
$$;


-- FN-4: functions created later by this role no longer get EXECUTE for PUBLIC / anon automatically.
-- Supabase still grants `authenticated` by default, so a new SECURITY DEFINER function still needs its
-- own REVOKE. Existing functions keep their explicit grants; every app .rpc() has an explicit grant.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon;
