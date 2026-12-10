-- Phase 2 Task 07 CAPTCHA and global abuse protection.
-- Prepared only. Not executed. Requires separate production approval.
BEGIN;
ALTER TABLE public.form_rate_limits DROP CONSTRAINT IF EXISTS form_rate_limits_scope_check;
ALTER TABLE public.form_rate_limits ADD CONSTRAINT form_rate_limits_scope_check
  CHECK (scope IN ('ip','email','global'));
CREATE TABLE IF NOT EXISTS public.captcha_token_claims (
  token_hash text PRIMARY KEY,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes'
);
ALTER TABLE public.captcha_token_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.captcha_token_claims FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.captcha_token_claims TO backup_reader;
CREATE POLICY "captcha claims backup reader select" ON public.captcha_token_claims FOR SELECT TO backup_reader USING (true);
CREATE OR REPLACE FUNCTION public.claim_captcha_token(p_token_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  DELETE FROM public.captcha_token_claims WHERE expires_at < now();
  INSERT INTO public.captcha_token_claims(token_hash) VALUES (p_token_hash)
  ON CONFLICT (token_hash) DO NOTHING;
  RETURN FOUND;
END; $$;
REVOKE EXECUTE ON FUNCTION public.claim_captcha_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_captcha_token(text) TO service_role;
COMMIT;
