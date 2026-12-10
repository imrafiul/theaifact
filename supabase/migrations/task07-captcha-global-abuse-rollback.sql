-- Guarded rollback for Task 07. Prepared only. Not executed.
-- Deploy Edge Functions without CAPTCHA/global scope first, then run.
BEGIN;
DELETE FROM public.form_rate_limits WHERE scope = 'global';
DROP FUNCTION IF EXISTS public.claim_captcha_token(text);
DROP TABLE IF EXISTS public.captcha_token_claims;
ALTER TABLE public.form_rate_limits DROP CONSTRAINT IF EXISTS form_rate_limits_scope_check;
ALTER TABLE public.form_rate_limits ADD CONSTRAINT form_rate_limits_scope_check
  CHECK (scope IN ('ip','email'));
COMMIT;
