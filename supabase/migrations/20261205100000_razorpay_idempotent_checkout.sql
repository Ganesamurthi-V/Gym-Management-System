-- Razorpay: idempotent checkout start, one payable order per checkout.
--
-- begin_member_online_payment() inserted a new attempt (and the order route a new Razorpay order) on
-- every call, so a double tap, a network resend, two tabs, or Checkout closed and reopened produced
-- two payable orders and the member could be charged twice for one renewal or due.
--
--   1. Idempotency key: the member app sends one UUID per checkout and repeats it on every retry.
--      A replay returns the same attempt and order; a key reused for another amount is refused.
--   2. Without a key match, the open order for the same kind, plan and amount is handed back.
--   3. The member row is locked, so the checks and the insert are atomic per member.
--
-- The function gains a 4th argument with a default, so the old 3-argument version is dropped and the
-- new one granted again. The app deployed before this migration still works with it (no key sent),
-- and the new app needs it: RUN THIS BEFORE THE DEPLOY.

ALTER TABLE public.razorpay_payment_attempts ADD COLUMN IF NOT EXISTS idempotency_key UUID;

-- One attempt per member per idempotency key; also serves the key lookup.
CREATE UNIQUE INDEX IF NOT EXISTS uq_razorpay_payment_attempts_member_idempotency
  ON public.razorpay_payment_attempts (member_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

DROP FUNCTION IF EXISTS public.begin_member_online_payment(TEXT, TEXT, INTEGER);
CREATE OR REPLACE FUNCTION public.begin_member_online_payment(
  p_kind            TEXT,
  p_plan_key        TEXT    DEFAULT NULL,
  p_amount          INTEGER DEFAULT NULL,
  p_idempotency_key UUID    DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member  public.members%ROWTYPE;
  v_prior   public.razorpay_payment_attempts%ROWTYPE;
  v_account TEXT;
  v_plans   JSONB;
  v_plan    JSONB;
  v_amount  INTEGER;
  v_id      UUID;
  v_order   TEXT;
  v_name    TEXT;
  v_gym     TEXT;
BEGIN
  -- Locked: one member's checkouts run one at a time, so the replay and reuse checks below and the
  -- insert are atomic. Two taps or two tabs can never both create a payable order.
  SELECT m.* INTO v_member
    FROM public.members m
   WHERE m.auth_user_id = auth.uid()
   LIMIT 1
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NOT_MEMBER';
  END IF;

  IF NOT public.member_app_allowed() THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'MEMBER_APP_BLOCKED';
  END IF;

  SELECT a.razorpay_account_id INTO v_account
    FROM public.gym_razorpay_accounts a
   WHERE a.gym_id = v_member.gym_id AND a.status = 'active';
  IF v_account IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NOT_CONNECTED';
  END IF;

  IF p_kind = 'renewal' THEN
    v_plans := public.renewal_plan_options(v_member.gym_id);
    IF jsonb_array_length(v_plans) = 0 THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NO_PLANS';
    END IF;
    SELECT p INTO v_plan FROM jsonb_array_elements(v_plans) p WHERE p->>'key' = p_plan_key LIMIT 1;
    IF v_plan IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_PLAN';
    END IF;
    v_amount := (v_plan->>'price')::int;
  ELSIF p_kind = 'due' THEN
    IF COALESCE(v_member.pending_amount, 0) <= 0 THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NOTHING_DUE';
    END IF;
    IF p_amount IS NULL OR p_amount < 1 OR p_amount > v_member.pending_amount THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_AMOUNT';
    END IF;
    v_amount := p_amount;
  ELSE
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_KIND';
  END IF;

  -- A manual UPI proof of the same kind is waiting for the owner: paying again online would
  -- charge the member twice for one thing.
  IF EXISTS (
    SELECT 1 FROM public.member_renewal_requests r
     WHERE r.member_id = v_member.id AND r.status = 'pending' AND r.request_type = p_kind
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ALREADY_PENDING';
  END IF;

  v_name := CASE WHEN p_kind = 'renewal' THEN v_plan->>'name' ELSE 'Due payment' END;

  -- 1. Idempotency key. The member app makes one key per checkout and sends it again on every retry
  --    (double tap, network resend, Checkout closed and reopened), so a replay gets the first answer:
  --    the same order, never a second one. Razorpay accepts one successful payment per order.
  IF p_idempotency_key IS NOT NULL THEN
    SELECT a.* INTO v_prior
      FROM public.razorpay_payment_attempts a
     WHERE a.member_id = v_member.id AND a.idempotency_key = p_idempotency_key;
    IF FOUND THEN
      IF v_prior.kind <> p_kind
         OR v_prior.amount_paise <> v_amount::bigint * 100
         OR v_prior.plan_name IS DISTINCT FROM v_name THEN
        -- Same key, different payment (or the plan price changed): never reuse it for another amount.
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'IDEMPOTENCY_MISMATCH';
      ELSIF v_prior.status IN ('applied', 'needs_review') THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ALREADY_PAID';
      ELSIF v_prior.status = 'created' AND v_prior.razorpay_account_id = v_account THEN
        v_id := v_prior.id;
        v_order := v_prior.razorpay_order_id;
      ELSIF v_prior.status = 'draft' AND v_prior.created_at > now() - interval '1 minute' THEN
        -- The first request is still creating the order.
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PAYMENT_STARTING';
      ELSE
        -- Expired, an order on a Razorpay account the gym has since replaced, or a draft whose order
        -- was never made (that request died): free the key and start afresh. An existing order still
        -- applies if it is ever paid.
        UPDATE public.razorpay_payment_attempts
           SET idempotency_key = NULL,
               status = CASE WHEN status = 'draft' THEN 'expired' ELSE status END,
               updated_at = now()
         WHERE id = v_prior.id;
      END IF;
    END IF;
  END IF;

  -- 2. No key match: the same checkout may still be open under another key (a second tab, a page
  --    reload, an older app without keys). Hand back its order instead of a new one.
  IF v_id IS NULL THEN
    SELECT a.id, a.razorpay_order_id INTO v_id, v_order
      FROM public.razorpay_payment_attempts a
     WHERE a.member_id = v_member.id
       AND a.kind = p_kind
       AND a.status = 'created'
       AND a.razorpay_order_id IS NOT NULL
       AND a.razorpay_account_id = v_account
       AND a.amount_paise = v_amount::bigint * 100
       AND a.plan_name IS NOT DISTINCT FROM v_name
       AND a.duration IS NOT DISTINCT FROM (CASE WHEN p_kind = 'renewal' THEN v_plan->>'duration' END)
       AND a.category IS NOT DISTINCT FROM (CASE WHEN p_kind = 'renewal' THEN v_plan->>'category' ELSE 'both' END)
       AND a.created_at > now() - interval '1 hour'
     ORDER BY a.created_at DESC
     LIMIT 1;
  END IF;

  -- 3. A new attempt.
  IF v_id IS NULL THEN
    -- Another request is creating this member's order right now (its draft has no order yet).
    -- The order route expires a draft whose order creation failed, so this never sticks.
    IF EXISTS (
      SELECT 1 FROM public.razorpay_payment_attempts a
       WHERE a.member_id = v_member.id AND a.kind = p_kind AND a.status = 'draft'
         AND a.created_at > now() - interval '1 minute'
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'PAYMENT_STARTING';
    END IF;

    INSERT INTO public.razorpay_payment_attempts
      (gym_id, member_id, kind, plan_name, duration, months, category, amount, amount_paise,
       razorpay_account_id, idempotency_key)
    VALUES
      (v_member.gym_id, v_member.id, p_kind, v_name,
       CASE WHEN p_kind = 'renewal' THEN v_plan->>'duration' END,
       CASE WHEN p_kind = 'renewal' THEN (v_plan->>'months')::int END,
       CASE WHEN p_kind = 'renewal' THEN v_plan->>'category' ELSE 'both' END,
       v_amount, v_amount::bigint * 100, v_account, p_idempotency_key)
    RETURNING id INTO v_id;
  END IF;

  SELECT g.name INTO v_gym FROM public.gyms g WHERE g.id = v_member.gym_id;

  RETURN jsonb_build_object(
    'attemptId', v_id,
    'orderId', v_order,
    'gymId', v_member.gym_id,
    'gymName', COALESCE(v_gym, ''),
    'kind', p_kind,
    'planName', v_name,
    'amount', v_amount,
    'amountPaise', v_amount::bigint * 100,
    'memberName', v_member.name,
    'memberPhone', v_member.phone,
    'memberEmail', v_member.email
  );
END;
$$;

REVOKE ALL ON FUNCTION public.begin_member_online_payment(TEXT, TEXT, INTEGER, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.begin_member_online_payment(TEXT, TEXT, INTEGER, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
