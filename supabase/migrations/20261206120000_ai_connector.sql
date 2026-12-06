-- AI connector (remote MCP server at /api/mcp): per-gym opt-in flag, audit log, confirm-before-act previews.
-- Idempotent. Run in the Supabase SQL editor; ship together with the AI connector deploy.

-- ── 1. gyms.ai_connector_enabled (owner opt-in, off by default) ─
ALTER TABLE public.gyms ADD COLUMN IF NOT EXISTS ai_connector_enabled BOOLEAN NOT NULL DEFAULT false;

-- gyms is column-granted for SELECT: a new column is unreadable by owners until granted.
GRANT SELECT (ai_connector_enabled) ON public.gyms TO authenticated;

-- The owner may flip this switch, so it joins the owner-writable allowlist of the gyms column guard.
-- (Full function body: same as supabase-schema.sql, with ai_connector_enabled added to v_allowed.)
CREATE OR REPLACE FUNCTION public.guard_gyms_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  -- Columns an owner may write. Everything else is admin/billing state.
  v_allowed TEXT[] := ARRAY['name','city','phone','gst_number','onboarding_completed','onboarding_data','ai_connector_enabled'];
BEGIN
  IF public.is_trusted_db_caller() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Onboarding may create the owner's gym, but only as a plain trial.
    IF NEW.owner_id IS DISTINCT FROM auth.uid()
       OR NEW.subscription_status <> 'trial'
       OR NEW.plan_type <> 'trial'
       OR NEW.is_active IS NOT TRUE
       OR NEW.subscription_ends_at IS NOT NULL
       -- A NULL trial end would be an endless trial (check_gym_active and the
       -- paywall read it as expired, but nothing should depend on that).
       OR NEW.trial_ends_at IS NULL
       OR NEW.trial_ends_at > now() + interval '31 days'
    THEN
      RAISE EXCEPTION 'gyms: owners can only create their own gym as a trial'
        USING ERRCODE = '42501';
    END IF;

    -- Reset every admin/billing field to its default for owner-created rows.
    NEW.is_vip                := false;
    NEW.is_payment_verified   := false;
    NEW.whatsapp_enabled      := true;
    NEW.priority_support      := false;
    NEW.auto_renewal_eligible := false;
    NEW.lifetime_offer        := false;
    NEW.login_disabled        := false;
    NEW.last_payment_amount   := NULL;
    NEW.last_payment_method   := NULL;
    NEW.last_transaction_id   := NULL;
    NEW.last_payment_date     := NULL;
    NEW.last_payment_status   := 'none';
    NEW.subscription_started_at := NULL;
    NEW.whatsapp_addon_until  := NULL;
    RETURN NEW;
  END IF;

  -- UPDATE: any change outside the allowlist is rejected.
  IF (to_jsonb(NEW) - v_allowed) IS DISTINCT FROM (to_jsonb(OLD) - v_allowed) THEN
    RAISE EXCEPTION 'gyms: only profile and onboarding fields can be changed by the owner'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- ── 2. ai_connector_audit (append-only) ─────────────────────
CREATE TABLE IF NOT EXISTS public.ai_connector_audit (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id      UUID        NOT NULL REFERENCES public.gyms(id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL,
  client_id   TEXT,
  tool        TEXT        NOT NULL,
  ok          BOOLEAN     NOT NULL,
  error_code  TEXT,
  duration_ms INTEGER,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_connector_audit_gym_created
  ON public.ai_connector_audit (gym_id, created_at DESC);
ALTER TABLE public.ai_connector_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner can read own ai audit" ON public.ai_connector_audit;
CREATE POLICY "Owner can read own ai audit"
  ON public.ai_connector_audit FOR SELECT
  USING (gym_id IN (SELECT id FROM public.gyms WHERE owner_id = (SELECT auth.uid())));

DROP POLICY IF EXISTS "Owner can insert own ai audit" ON public.ai_connector_audit;
CREATE POLICY "Owner can insert own ai audit"
  ON public.ai_connector_audit FOR INSERT
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND gym_id IN (SELECT id FROM public.gyms WHERE owner_id = (SELECT auth.uid()))
  );

REVOKE ALL ON public.ai_connector_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.ai_connector_audit TO authenticated;

-- ── 3. ai_action_previews (single-use, 15 minutes at most) ──
CREATE TABLE IF NOT EXISTS public.ai_action_previews (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id     UUID        NOT NULL REFERENCES public.gyms(id) ON DELETE CASCADE,
  user_id    UUID        NOT NULL,
  action     TEXT        NOT NULL,
  args       JSONB       NOT NULL,
  summary    JSONB       NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ai_action_previews_expiry_check CHECK (expires_at <= created_at + interval '15 minutes')
);
CREATE INDEX IF NOT EXISTS idx_ai_action_previews_gym_created
  ON public.ai_action_previews (gym_id, created_at DESC);
ALTER TABLE public.ai_action_previews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner can read own ai previews" ON public.ai_action_previews;
CREATE POLICY "Owner can read own ai previews"
  ON public.ai_action_previews FOR SELECT
  USING (gym_id IN (SELECT id FROM public.gyms WHERE owner_id = (SELECT auth.uid())));

DROP POLICY IF EXISTS "Owner can insert own ai previews" ON public.ai_action_previews;
CREATE POLICY "Owner can insert own ai previews"
  ON public.ai_action_previews FOR INSERT
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND gym_id IN (SELECT id FROM public.gyms WHERE owner_id = (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "Owner can update own ai previews" ON public.ai_action_previews;
CREATE POLICY "Owner can update own ai previews"
  ON public.ai_action_previews FOR UPDATE
  USING (
    user_id = (SELECT auth.uid())
    AND gym_id IN (SELECT id FROM public.gyms WHERE owner_id = (SELECT auth.uid()))
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND gym_id IN (SELECT id FROM public.gyms WHERE owner_id = (SELECT auth.uid()))
  );

REVOKE ALL ON public.ai_action_previews FROM PUBLIC, anon, authenticated;
-- Column grants: a client holding the owner's token could otherwise re-arm a used preview, extend
-- its expiry or backdate created_at through PostgREST. consumePreview only ever sets used_at.
GRANT SELECT ON public.ai_action_previews TO authenticated;
GRANT INSERT (gym_id, user_id, action, args, summary, expires_at) ON public.ai_action_previews TO authenticated;
GRANT UPDATE (used_at) ON public.ai_action_previews TO authenticated;
