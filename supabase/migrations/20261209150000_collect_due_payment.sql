-- Atomic due collection (idempotent; safe to run twice).
-- MUST be applied BEFORE the deploy: app/api/dues/collect and app/api/dues/mark-paid now call this RPC.
-- Folded into supabase-schema.sql (functions + privileges sections).
--
-- One transaction: lock the member row, lower pending_amount, write the due_payments ledger row.
-- SECURITY INVOKER on purpose: the caller's RLS decides which member rows are visible and writable, so
-- a member of another gym is simply NOT_FOUND, and any owner write-policy gate (e.g. subscription
-- paywall) applies here without a second copy. gym_id on the ledger row comes from the locked member
-- row, never from the caller.
-- p_amount NULL means "everything pending" (Mark Paid), decided under the row lock so it cannot race.
-- A positive p_amount above the balance is capped to the balance (same rule the route always had).
DROP FUNCTION IF EXISTS public.collect_due_payment(UUID, TEXT, INTEGER);
CREATE FUNCTION public.collect_due_payment(
  p_member_id    UUID,
  p_payment_mode TEXT,
  p_amount       INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_gym_id  UUID;
  v_pending INTEGER;
  v_collect INTEGER;
  v_payment UUID;
BEGIN
  IF p_payment_mode IS NULL OR p_payment_mode NOT IN ('cash', 'upi', 'card') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_PAYMENT_MODE';
  END IF;
  IF p_amount IS NOT NULL AND p_amount <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'INVALID_AMOUNT';
  END IF;

  SELECT m.gym_id, COALESCE(m.pending_amount, 0) INTO v_gym_id, v_pending
    FROM public.members m
   WHERE m.id = p_member_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NOT_FOUND';
  END IF;

  v_collect := LEAST(COALESCE(p_amount, v_pending), v_pending);
  IF v_collect <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NOTHING_DUE';
  END IF;

  UPDATE public.members
     SET pending_amount = v_pending - v_collect
   WHERE id = p_member_id AND gym_id = v_gym_id;

  INSERT INTO public.due_payments (gym_id, member_id, amount, payment_mode)
  VALUES (v_gym_id, p_member_id, v_collect, p_payment_mode)
  RETURNING id INTO v_payment;

  RETURN jsonb_build_object('collected', v_collect, 'newPending', v_pending - v_collect, 'paymentId', v_payment);
END;
$$;

REVOKE ALL ON FUNCTION public.collect_due_payment(UUID, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.collect_due_payment(UUID, TEXT, INTEGER) TO authenticated;
