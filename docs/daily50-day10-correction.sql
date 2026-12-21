-- Daily 50 day 10 correction, checked 2026-12-21. Run once.
-- Cause: the NightCafe update in daily50-day10-import.sql set paid_label,
-- comm_status, comm_label and last_checked, but the local catalog also
-- changed freeCons. The validated sync compares freeCons as a verified
-- fact field, so the Day 10 deploy build failed on that one mismatch and
-- production stayed at the previous sitemap (2,380 URLs, zoho-vault 404).
-- This aligns the database row with the local catalog exactly.
BEGIN;
UPDATE public.tools SET free_cons = '["Only 5 base credits per day", "Faster models need paid credits", "Commercial use needs rights to any original assets used"]'::jsonb WHERE slug = 'nightcafe';
COMMIT;
