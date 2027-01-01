-- Daily 50 day 20 correction, checked 2026-12-31. Run once.
-- Cause: fundraise-up, innago and zeffy were imported with paid_num NULL
-- while their paid labels name transaction based pricing or no paid plan.
-- The catalog validator requires a numeric paidNum when paidLabel names a
-- price, so the Day 20 deploy build failed. These three have no paid plan
-- subscription price, so paidNum is 0, matching the local catalog exactly.
BEGIN;
UPDATE public.tools SET paid_num = 0 WHERE slug IN ('fundraise-up', 'innago', 'zeffy') AND paid_num IS NULL;
COMMIT;
