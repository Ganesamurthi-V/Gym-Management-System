-- Custom-length plans (for example 6 months) for memberships, member renewals and online payments.
--
-- The Plans page and Add member let an owner choose a custom length (1 to 24 months), but the
-- database only accepted 1, 3 and 12: adding a member on a custom plan failed, and the member app left
-- custom plans out of renewal. Every function that creates a membership already works from `months`
-- (start + N months, IST), so only the column checks and the plan list change.
--
--   memberships.plan                  + 'custom'
--   member_renewal_requests           duration + 'custom', months 1..24
--   razorpay_payment_attempts         duration + 'custom', months 1..24
--   renewal_plan_options()            offers custom plans with their own month count
--
-- Additive: every existing row already passes the wider checks. Safe before or after the deploy.

ALTER TABLE public.memberships DROP CONSTRAINT IF EXISTS memberships_plan_check;
ALTER TABLE public.memberships ADD CONSTRAINT memberships_plan_check
  CHECK (plan IN ('monthly', 'quarterly', 'annual', 'custom'));

ALTER TABLE public.member_renewal_requests DROP CONSTRAINT IF EXISTS member_renewal_requests_duration_check;
ALTER TABLE public.member_renewal_requests ADD CONSTRAINT member_renewal_requests_duration_check
  CHECK (duration IN ('monthly', 'quarterly', 'annual', 'custom'));
ALTER TABLE public.member_renewal_requests DROP CONSTRAINT IF EXISTS member_renewal_requests_months_check;
ALTER TABLE public.member_renewal_requests ADD CONSTRAINT member_renewal_requests_months_check
  CHECK (months BETWEEN 1 AND 24);

ALTER TABLE public.razorpay_payment_attempts DROP CONSTRAINT IF EXISTS razorpay_payment_attempts_duration_check;
ALTER TABLE public.razorpay_payment_attempts ADD CONSTRAINT razorpay_payment_attempts_duration_check
  CHECK (duration IN ('monthly', 'quarterly', 'annual', 'custom'));
ALTER TABLE public.razorpay_payment_attempts DROP CONSTRAINT IF EXISTS razorpay_payment_attempts_months_check;
ALTER TABLE public.razorpay_payment_attempts ADD CONSTRAINT razorpay_payment_attempts_months_check
  CHECK (months BETWEEN 1 AND 24);

-- Same signature and return type: CREATE OR REPLACE keeps the existing (no client) grants.
CREATE OR REPLACE FUNCTION public.renewal_plan_options(p_gym_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'key', t.idx::text, 'name', t.name, 'duration', t.duration,
        'months', t.months, 'category', t.category, 'price', t.price
      ) ORDER BY t.idx
    ),
    '[]'::jsonb
  )
  FROM (
    SELECT (e.ord - 1)::int AS idx,
           left(trim(COALESCE(NULLIF(e.elem->>'planName', ''), 'Plan')), 100) AS name,
           e.elem->>'duration' AS duration,
           CASE e.elem->>'duration'
             WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 3 WHEN 'annual' THEN 12
             -- Custom length: the owner's month count, 1 to 24 (the Plans page's own limit).
             WHEN 'custom' THEN CASE
               WHEN (e.elem->>'customDurationMonths') ~ '^[0-9]{1,2}$'
                AND (e.elem->>'customDurationMonths')::int BETWEEN 1 AND 24
               THEN (e.elem->>'customDurationMonths')::int END
           END AS months,
           CASE WHEN e.elem->>'category' IN ('strength', 'cardio') THEN e.elem->>'category' ELSE 'both' END AS category,
           CASE WHEN (e.elem->>'price') ~ '^[0-9]{1,9}(\.[0-9]+)?$'
                THEN round((e.elem->>'price')::numeric)::int END AS price
      FROM public.gyms g,
           LATERAL jsonb_array_elements(
             CASE WHEN jsonb_typeof(g.onboarding_data->'plans') = 'array'
                  THEN g.onboarding_data->'plans' ELSE '[]'::jsonb END
           ) WITH ORDINALITY AS e(elem, ord)
     WHERE g.id = p_gym_id
  ) t
  WHERE t.months IS NOT NULL AND t.price IS NOT NULL AND t.price > 0
$$;
REVOKE ALL ON FUNCTION public.renewal_plan_options(UUID) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
