-- Removes the "250 unique customers per rolling 24 h" WhatsApp reservation. That limit was
-- wrong information, so nothing enforces or tracks it any more.
--
-- DEPLOY ORDER: deploy the code FIRST, then run this migration. The previous code calls
-- reserve_whatsapp_recipient() before every send and fails closed (sends nothing) when the
-- function is missing, so running this first would stop all WhatsApp sends until the new
-- code is live. The new code never calls any of these objects.
--
-- Idempotent. Dropping the table also drops its index, RLS policy and grants.

drop function if exists public.reserve_whatsapp_recipient(text, int);
drop function if exists public.release_whatsapp_recipient(text);
drop function if exists public.whatsapp_recipient_window_usage();

drop table if exists public.whatsapp_recipient_window;
