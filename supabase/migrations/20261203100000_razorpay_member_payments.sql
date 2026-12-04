-- Connect with Razorpay: members pay renewals and dues online to the gym's own Razorpay account.
-- Idempotent: safe to run more than once. Run in the Supabase SQL editor BEFORE the app deploy that
-- ships the Razorpay routes (the routes call these functions; with the feature secrets unset the app
-- never calls them, so running it early is harmless).
--
--   A. gym_razorpay_accounts: each gym's OAuth connection. Tokens are AES-256-GCM encrypted by the
--      app (gym id as AAD). Service role only: RLS on, deny-all policy, no table privileges.
--   B. razorpay_payment_attempts: one row per checkout. Members and owners can SELECT their own rows;
--      every write goes through the definer functions below or the service role.
--   C. begin_member_online_payment (member), attach_razorpay_order / apply_razorpay_payment /
--      record_razorpay_adjustment (service role only), get_owner_razorpay_status (owner).
--   D. get_member_renewal_options() gains `online`.

-- ════════════════════════════════════════════════════════════
-- A. gym_razorpay_accounts
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.gym_razorpay_accounts (
  gym_id              UUID        PRIMARY KEY REFERENCES public.gyms(id) ON DELETE CASCADE,
  razorpay_account_id TEXT        NOT NULL CHECK (char_length(razorpay_account_id) BETWEEN 1 AND 64),
  -- The Checkout key for this sub-merchant. Not a secret (the browser receives it), stored plain.
  public_token        TEXT,
  access_token_enc    TEXT,
  refresh_token_enc   TEXT,
  access_expires_at   TIMESTAMPTZ,
  -- Bumped on every token write: a refresh only saves if the version it read is still current, so
  -- two Lambdas refreshing at once cannot both keep a (single-use) refresh token.
  token_version       INTEGER     NOT NULL DEFAULT 0,
  -- Who may refresh right now. Taken with a conditional UPDATE; expires so a crashed holder frees it.
  refresh_lease_until TIMESTAMPTZ,
  status              TEXT        NOT NULL DEFAULT 'active'
                                  CHECK (status IN ('active', 'reauth_required', 'revoked')),
  mode                TEXT        NOT NULL DEFAULT 'live' CHECK (mode IN ('test', 'live')),
  connected_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One gym per Razorpay account while the link is live. A revoked row keeps its account id for the
-- record, so it must not stop another gym (or the same one) from connecting that account again.
CREATE UNIQUE INDEX IF NOT EXISTS uq_gym_razorpay_accounts_account_live
  ON public.gym_razorpay_accounts (razorpay_account_id) WHERE status <> 'revoked';

ALTER TABLE public.gym_razorpay_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Service role only" ON public.gym_razorpay_accounts;
CREATE POLICY "Service role only" ON public.gym_razorpay_accounts
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
REVOKE ALL ON public.gym_razorpay_accounts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.gym_razorpay_accounts TO service_role;

-- ════════════════════════════════════════════════════════════
-- B. razorpay_payment_attempts
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.razorpay_payment_attempts (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id              UUID        NOT NULL REFERENCES public.gyms(id) ON DELETE CASCADE,
  member_id           UUID        NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  kind                TEXT        NOT NULL CHECK (kind IN ('renewal', 'due')),
  -- Plan snapshot at checkout, so an owner editing plans mid-payment cannot change what was bought.
  plan_name           TEXT        NOT NULL,
  duration            TEXT        CHECK (duration IN ('monthly', 'quarterly', 'annual')),
  months              INTEGER     CHECK (months IN (1, 3, 12)),
  category            TEXT        NOT NULL DEFAULT 'both' CHECK (category IN ('strength', 'cardio', 'both')),
  amount              INTEGER     NOT NULL CHECK (amount > 0),
  amount_paise        BIGINT      NOT NULL,
  -- The account the order was created on; a payment reported for any other account is not applied.
  razorpay_account_id TEXT        NOT NULL,
  razorpay_order_id   TEXT        UNIQUE,
  razorpay_payment_id TEXT        UNIQUE,
  -- A further payment on an order that was already applied (kept for the owner to refund).
  extra_payment_id    TEXT,
  method              TEXT        CHECK (char_length(method) <= 30),
  status              TEXT        NOT NULL DEFAULT 'draft'
                                  CHECK (status IN ('draft', 'created', 'applied', 'needs_review', 'expired')),
  review_reason       TEXT        CHECK (review_reason IN
                                  ('excess', 'second_payment', 'mismatch', 'refunded_before_apply', 'repeat_payment')),
  membership_id       UUID        REFERENCES public.memberships(id) ON DELETE SET NULL,
  due_payment_id      UUID        REFERENCES public.due_payments(id) ON DELETE SET NULL,
  start_date          DATE,
  end_date            DATE,
  collected           INTEGER,
  excess_amount       INTEGER     NOT NULL DEFAULT 0 CHECK (excess_amount >= 0),
  refunded_paise      BIGINT      NOT NULL DEFAULT 0 CHECK (refunded_paise >= 0),
  disputed            BOOLEAN     NOT NULL DEFAULT false,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  applied_at          TIMESTAMPTZ,
  CONSTRAINT razorpay_payment_attempts_paise_check CHECK (amount_paise = amount::bigint * 100),
  CONSTRAINT razorpay_payment_attempts_renewal_has_plan_check
    CHECK (kind <> 'renewal' OR (duration IS NOT NULL AND months IS NOT NULL))
);

-- Same-tenant member key (see "Same-tenant foreign keys" in supabase-schema.sql).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'fk_razorpay_payment_attempts_member_same_gym'
       AND conrelid = 'public.razorpay_payment_attempts'::regclass
  ) THEN
    ALTER TABLE public.razorpay_payment_attempts
      ADD CONSTRAINT fk_razorpay_payment_attempts_member_same_gym
      FOREIGN KEY (member_id, gym_id) REFERENCES public.members (id, gym_id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_razorpay_payment_attempts_gym_created
  ON public.razorpay_payment_attempts (gym_id, created_at DESC);
-- The daily reconcile reads only unfinished rows.
CREATE INDEX IF NOT EXISTS idx_razorpay_payment_attempts_open
  ON public.razorpay_payment_attempts (status, created_at) WHERE status IN ('draft', 'created');
CREATE INDEX IF NOT EXISTS idx_razorpay_payment_attempts_member_gym
  ON public.razorpay_payment_attempts (member_id, gym_id);
CREATE INDEX IF NOT EXISTS idx_razorpay_payment_attempts_membership
  ON public.razorpay_payment_attempts (membership_id);
CREATE INDEX IF NOT EXISTS idx_razorpay_payment_attempts_due_payment
  ON public.razorpay_payment_attempts (due_payment_id);
CREATE INDEX IF NOT EXISTS idx_razorpay_payment_attempts_extra_payment
  ON public.razorpay_payment_attempts (extra_payment_id) WHERE extra_payment_id IS NOT NULL;

ALTER TABLE public.razorpay_payment_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Gym owners can view razorpay payment attempts" ON public.razorpay_payment_attempts;
CREATE POLICY "Gym owners can view razorpay payment attempts"
  ON public.razorpay_payment_attempts FOR SELECT
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.gyms WHERE id = razorpay_payment_attempts.gym_id AND owner_id = (SELECT auth.uid())));

DROP POLICY IF EXISTS "Members can view their own razorpay payment attempts" ON public.razorpay_payment_attempts;
CREATE POLICY "Members can view their own razorpay payment attempts"
  ON public.razorpay_payment_attempts FOR SELECT
  TO authenticated
  USING (
    member_id IN (SELECT id FROM public.members WHERE auth_user_id = (SELECT auth.uid()))
    AND (SELECT public.member_app_allowed())
  );

REVOKE ALL ON public.razorpay_payment_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.razorpay_payment_attempts TO authenticated;
GRANT ALL ON public.razorpay_payment_attempts TO service_role;

-- ════════════════════════════════════════════════════════════
-- C. Functions
-- ════════════════════════════════════════════════════════════

-- ── begin_member_online_payment: the member starts a checkout ──
-- Member from auth.uid(); price from the gym's plans, due amount checked against the real balance.
-- Nothing but the plan key or due amount comes from the client. Inserts a 'draft' the server then
-- turns into a Razorpay order. Returns what the server needs to create that order.
CREATE OR REPLACE FUNCTION public.begin_member_online_payment(
  p_kind     TEXT,
  p_plan_key TEXT    DEFAULT NULL,
  p_amount   INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member  public.members%ROWTYPE;
  v_account TEXT;
  v_plans   JSONB;
  v_plan    JSONB;
  v_amount  INTEGER;
  v_id      UUID;
  v_gym     TEXT;
BEGIN
  SELECT m.* INTO v_member
    FROM public.members m
   WHERE m.auth_user_id = auth.uid()
   LIMIT 1;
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

  INSERT INTO public.razorpay_payment_attempts
    (gym_id, member_id, kind, plan_name, duration, months, category, amount, amount_paise, razorpay_account_id)
  VALUES
    (v_member.gym_id, v_member.id, p_kind,
     CASE WHEN p_kind = 'renewal' THEN v_plan->>'name' ELSE 'Due payment' END,
     CASE WHEN p_kind = 'renewal' THEN v_plan->>'duration' END,
     CASE WHEN p_kind = 'renewal' THEN (v_plan->>'months')::int END,
     CASE WHEN p_kind = 'renewal' THEN v_plan->>'category' ELSE 'both' END,
     v_amount, v_amount::bigint * 100, v_account)
  RETURNING id INTO v_id;

  SELECT g.name INTO v_gym FROM public.gyms g WHERE g.id = v_member.gym_id;

  RETURN jsonb_build_object(
    'attemptId', v_id,
    'gymId', v_member.gym_id,
    'gymName', COALESCE(v_gym, ''),
    'kind', p_kind,
    'planName', CASE WHEN p_kind = 'renewal' THEN v_plan->>'name' ELSE 'Due payment' END,
    'amount', v_amount,
    'amountPaise', v_amount::bigint * 100,
    'memberName', v_member.name,
    'memberPhone', v_member.phone,
    'memberEmail', v_member.email
  );
END;
$$;

-- ── attach_razorpay_order: draft -> created, once ──
CREATE OR REPLACE FUNCTION public.attach_razorpay_order(
  p_attempt_id UUID,
  p_order_id   TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.razorpay_payment_attempts
     SET razorpay_order_id = p_order_id, status = 'created', updated_at = now()
   WHERE id = p_attempt_id AND status = 'draft' AND razorpay_order_id IS NULL;
  RETURN FOUND;
END;
$$;

-- ── apply_razorpay_payment: the only place an online payment becomes a membership or due payment ──
-- Called with the service role only, after the caller has either verified the webhook HMAC or
-- fetched the payment from Razorpay itself. Idempotent: the attempt row is locked by order id, so
-- replayed or reordered webhooks, the verify route and the daily reconcile all queue on one lock and
-- exactly one of them gets result 'applied' (the only result that runs side effects).
CREATE OR REPLACE FUNCTION public.apply_razorpay_payment(
  p_order_id       TEXT,
  p_payment_id     TEXT,
  p_account_id     TEXT,
  p_amount_paise   BIGINT,
  p_currency       TEXT,
  p_method         TEXT,
  p_refunded_paise BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_att        public.razorpay_payment_attempts%ROWTYPE;
  v_refunded   BIGINT  := GREATEST(COALESCE(p_refunded_paise, 0), 0);
  v_method     TEXT    := left(p_method, 30);
  -- Same values the existing checks and reports accept: card for cards, every other method is upi.
  v_mode       TEXT    := CASE WHEN p_method = 'card' THEN 'card' ELSE 'upi' END;
  v_today      DATE    := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_pending    INTEGER;
  v_latest     DATE;
  v_start      DATE;
  v_end        DATE;
  v_collect    INTEGER := 0;
  v_excess     INTEGER := 0;
  v_reason     TEXT;
  v_membership UUID;
  v_due        UUID;
BEGIN
  IF p_order_id IS NULL OR p_payment_id IS NULL THEN
    RETURN jsonb_build_object('result', 'unknown_order');
  END IF;

  SELECT a.* INTO v_att
    FROM public.razorpay_payment_attempts a
   WHERE a.razorpay_order_id = p_order_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'unknown_order');
  END IF;

  IF v_att.status = 'applied' THEN
    IF v_att.razorpay_payment_id = p_payment_id THEN
      UPDATE public.razorpay_payment_attempts
         SET refunded_paise = v_refunded, updated_at = now()
       WHERE id = v_att.id AND refunded_paise < v_refunded;
      RETURN jsonb_build_object('result', 'already_applied', 'attemptId', v_att.id, 'kind', v_att.kind,
        'endDate', v_att.end_date, 'collected', v_att.collected);
    END IF;
    -- A second payment on an order that already counted: keep the first, flag it for a refund.
    UPDATE public.razorpay_payment_attempts
       SET review_reason = 'second_payment', extra_payment_id = p_payment_id, updated_at = now()
     WHERE id = v_att.id;
    RETURN jsonb_build_object('result', 'second_payment', 'attemptId', v_att.id, 'kind', v_att.kind,
      'endDate', v_att.end_date, 'collected', v_att.collected);
  END IF;

  IF v_att.status = 'needs_review' THEN
    IF v_att.razorpay_payment_id IS DISTINCT FROM p_payment_id THEN
      UPDATE public.razorpay_payment_attempts
         SET extra_payment_id = p_payment_id, updated_at = now()
       WHERE id = v_att.id;
    END IF;
    RETURN jsonb_build_object('result', 'needs_review', 'attemptId', v_att.id, 'kind', v_att.kind);
  END IF;

  -- 'expired' is accepted on purpose: a late capture after the reconcile gave up must not be lost.
  IF v_att.status NOT IN ('created', 'expired') THEN
    RETURN jsonb_build_object('result', 'unknown_order');
  END IF;

  IF p_account_id IS DISTINCT FROM v_att.razorpay_account_id
     OR p_amount_paise IS DISTINCT FROM v_att.amount_paise
     OR upper(COALESCE(p_currency, '')) <> 'INR' THEN
    v_reason := 'mismatch';
  ELSIF v_refunded >= v_att.amount_paise THEN
    v_reason := 'refunded_before_apply';
  END IF;

  -- Lock the member: serialises with the owner's Collect and manual approvals on the same balance.
  IF v_reason IS NULL THEN
    SELECT m.pending_amount INTO v_pending
      FROM public.members m
     WHERE m.id = v_att.member_id AND m.gym_id = v_att.gym_id
       FOR UPDATE;
    IF NOT FOUND THEN
      v_reason := 'mismatch';
    END IF;
  END IF;

  IF v_reason IS NOT NULL THEN
    UPDATE public.razorpay_payment_attempts
       SET status = 'needs_review', review_reason = v_reason, razorpay_payment_id = p_payment_id,
           method = v_method, refunded_paise = GREATEST(refunded_paise, v_refunded), updated_at = now()
     WHERE id = v_att.id;
    RETURN jsonb_build_object('result', 'needs_review', 'attemptId', v_att.id, 'kind', v_att.kind);
  END IF;

  IF v_att.kind = 'renewal' THEN
    -- Same rule as renewalStartDate / renewalEndDate in lib/renewal/dates.ts: a member still covered
    -- keeps every paid day (start the day after the latest end), a lapsed member starts today (IST).
    -- date + interval 'N months' clamps month ends exactly like date-fns addMonths.
    SELECT max(ms.end_date) INTO v_latest
      FROM public.memberships ms
     WHERE ms.member_id = v_att.member_id AND ms.gym_id = v_att.gym_id;
    v_start := CASE WHEN v_latest IS NOT NULL AND v_latest >= v_today THEN v_latest + 1 ELSE v_today END;
    v_end   := (v_start + make_interval(months => v_att.months))::date;

    INSERT INTO public.memberships
      (member_id, gym_id, plan, category, start_date, end_date, amount, admission_fee, due_amount, payment_mode)
    VALUES
      (v_att.member_id, v_att.gym_id, v_att.duration, v_att.category, v_start, v_end, v_att.amount, 0, 0, v_mode)
    RETURNING id INTO v_membership;

    INSERT INTO public.member_portal_activity (gym_id, member_id, activity, performed_by)
    VALUES (v_att.gym_id, v_att.member_id, 'membership_renewed', 'system');

    v_collect := v_att.amount;
    -- Two renewals paid within a day are usually one double tap; both count, the owner decides.
    IF EXISTS (
      SELECT 1 FROM public.razorpay_payment_attempts o
       WHERE o.member_id = v_att.member_id AND o.kind = 'renewal' AND o.status = 'applied'
         AND o.id <> v_att.id AND o.applied_at > now() - interval '24 hours'
    ) THEN
      v_reason := 'repeat_payment';
    END IF;
  ELSE
    -- The balance may have dropped since checkout (cash collected meanwhile): collect what is still
    -- owed and record the rest as excess for the owner to refund.
    v_collect := LEAST(v_att.amount, GREATEST(COALESCE(v_pending, 0), 0));
    v_excess  := v_att.amount - v_collect;
    IF v_collect > 0 THEN
      UPDATE public.members
         SET pending_amount = v_pending - v_collect
       WHERE id = v_att.member_id AND gym_id = v_att.gym_id;
      INSERT INTO public.due_payments (gym_id, member_id, amount, payment_mode)
      VALUES (v_att.gym_id, v_att.member_id, v_collect, v_mode)
      RETURNING id INTO v_due;
    END IF;
    IF v_excess > 0 THEN
      v_reason := 'excess';
    END IF;
  END IF;

  UPDATE public.razorpay_payment_attempts
     SET status = 'applied', review_reason = v_reason, razorpay_payment_id = p_payment_id,
         method = v_method, refunded_paise = GREATEST(refunded_paise, v_refunded),
         membership_id = v_membership, due_payment_id = v_due,
         start_date = v_start, end_date = v_end, collected = v_collect, excess_amount = v_excess,
         applied_at = now(), updated_at = now()
   WHERE id = v_att.id;

  RETURN jsonb_build_object(
    'result', 'applied',
    'attemptId', v_att.id,
    'gymId', v_att.gym_id,
    'memberId', v_att.member_id,
    'kind', v_att.kind,
    'planName', v_att.plan_name,
    'duration', v_att.duration,
    'membershipId', v_membership,
    'duePaymentId', v_due,
    'startDate', v_start,
    'endDate', v_end,
    'previousEndDate', v_latest,
    'collected', v_collect,
    'excess', v_excess,
    'reviewReason', v_reason,
    'manualPending', EXISTS (
      SELECT 1 FROM public.member_renewal_requests r
       WHERE r.member_id = v_att.member_id AND r.status = 'pending' AND r.request_type = v_att.kind
    )
  );
END;
$$;

-- ── record_razorpay_adjustment: refunds and disputes ──
-- Order-independent: refunded only grows (max), disputed only turns on (OR), so webhooks arriving in
-- any order or more than once give the same row. Nothing is reversed automatically.
CREATE OR REPLACE FUNCTION public.record_razorpay_adjustment(
  p_payment_id     TEXT,
  p_refunded_paise BIGINT,
  p_disputed       BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.razorpay_payment_attempts
     SET refunded_paise = GREATEST(refunded_paise, COALESCE(p_refunded_paise, 0)),
         disputed       = disputed OR COALESCE(p_disputed, false),
         updated_at     = now()
   WHERE razorpay_payment_id = p_payment_id OR extra_payment_id = p_payment_id;
  RETURN FOUND;
END;
$$;

-- ── get_owner_razorpay_status: connection state for the owner's account page (never tokens) ──
CREATE OR REPLACE FUNCTION public.get_owner_razorpay_status()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status  TEXT;
  v_account TEXT;
  v_mode    TEXT;
BEGIN
  SELECT a.status, a.razorpay_account_id, a.mode INTO v_status, v_account, v_mode
    FROM public.gym_razorpay_accounts a
    JOIN public.gyms g ON g.id = a.gym_id
   WHERE g.owner_id = auth.uid()
   LIMIT 1;
  IF v_status IS NULL THEN
    RETURN jsonb_build_object('status', 'not_connected', 'accountId', NULL, 'mode', NULL);
  END IF;
  RETURN jsonb_build_object('status', v_status, 'accountId', v_account, 'mode', v_mode);
END;
$$;

REVOKE ALL ON FUNCTION public.begin_member_online_payment(TEXT, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.begin_member_online_payment(TEXT, TEXT, INTEGER) TO authenticated;
REVOKE ALL ON FUNCTION public.get_owner_razorpay_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_owner_razorpay_status() TO authenticated;
REVOKE ALL ON FUNCTION public.attach_razorpay_order(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attach_razorpay_order(UUID, TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.apply_razorpay_payment(TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_razorpay_payment(TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, BIGINT) TO service_role;
REVOKE ALL ON FUNCTION public.record_razorpay_adjustment(TEXT, BIGINT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_razorpay_adjustment(TEXT, BIGINT, BOOLEAN) TO service_role;

-- ════════════════════════════════════════════════════════════
-- D. get_member_renewal_options(): adds `online`
-- ════════════════════════════════════════════════════════════
-- Same signature and return type, so CREATE OR REPLACE keeps the existing grants.
-- `online` is true when the gym has an ACTIVE Razorpay connection; the app ANDs it with its own
-- feature switch (secrets set, pilot list) before showing the button.
CREATE OR REPLACE FUNCTION public.get_member_renewal_options()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_gym_id   UUID;
  v_gym_name TEXT;
  v_upi      JSONB;
BEGIN
  SELECT m.gym_id INTO v_gym_id
    FROM public.members m
   WHERE m.auth_user_id = auth.uid()
   LIMIT 1;
  IF v_gym_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT g.name INTO v_gym_name FROM public.gyms g WHERE g.id = v_gym_id;

  SELECT jsonb_build_object('upiId', u.upi_id, 'merchantName', u.merchant_name, 'merchantCode', u.merchant_code)
    INTO v_upi
    FROM public.gym_upi_config u
   WHERE u.gym_id = v_gym_id;

  RETURN jsonb_build_object(
    'gymName', COALESCE(v_gym_name, ''),
    'plans', public.renewal_plan_options(v_gym_id),
    'upi', v_upi,
    'online', EXISTS (
      SELECT 1 FROM public.gym_razorpay_accounts a WHERE a.gym_id = v_gym_id AND a.status = 'active'
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_member_renewal_options() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_member_renewal_options() TO authenticated;
