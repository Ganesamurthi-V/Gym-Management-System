-- Members can correct their own contact details from the member app (Account > Personal details > Edit).
-- Safe to run more than once. Until it is run, saving shows "Could not save" and changes nothing.

-- Phone, date of birth and blood group are left out on purpose: the gym desk changes those
-- (WhatsApp reminders go to the phone).
-- An earlier draft, run on staging only, also let members change their phone.
DROP FUNCTION IF EXISTS public.update_my_details(TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.update_my_details(
  p_email           TEXT,
  p_area            TEXT,
  p_emergency_name  TEXT,
  p_emergency_phone TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;
  -- Same gate as the rest of the member app: plan-blocked or suspended members change nothing.
  IF NOT public.member_app_allowed() THEN
    RAISE EXCEPTION 'member_app_not_allowed' USING ERRCODE = '42501';
  END IF;
  -- Callable with the public anon key and a member login, so the limits are checked here too.
  IF (NULLIF(p_emergency_phone, '') IS NOT NULL AND p_emergency_phone !~ '^[0-9]{10}$')
     OR char_length(COALESCE(p_email, '')) > 254
     OR (NULLIF(btrim(p_email), '') IS NOT NULL AND btrim(p_email) !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$')
     OR char_length(COALESCE(p_area, '')) > 100
     OR char_length(COALESCE(p_emergency_name, '')) > 100 THEN
    RAISE EXCEPTION 'invalid_details' USING ERRCODE = '22023';
  END IF;

  UPDATE members
     SET email           = NULLIF(btrim(p_email), ''),
         area            = NULLIF(btrim(p_area), ''),
         emergency_name  = NULLIF(btrim(p_emergency_name), ''),
         emergency_phone = NULLIF(p_emergency_phone, '')
   WHERE auth_user_id = v_uid;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_details(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_details(TEXT, TEXT, TEXT, TEXT) TO authenticated;
