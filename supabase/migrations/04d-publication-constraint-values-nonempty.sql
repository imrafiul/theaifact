-- Task 08, publication constraint correction: MINIMAL AMENDMENT.
--
-- Status: APPLIED to production 5 Dec 2026 23:42 +06 (17:42 UTC).
-- Approved by the owner 5 Dec 2026 23:34 +06 (correction + amendment).
-- This amendment was prepared because isolation testing showed the
-- prepared correction does not satisfy one requirement in the owner
-- brief (see below). It was applied AFTER the correction, never
-- instead of it. Original evidence file SHA-256
-- c86a116c9d4e0f3da278eac11a377831c4e7f88ba72212589ac0884e9d0f6ac8.
--
-- Gap it closes (owner brief requirement): "Published slug and
-- evidence cannot contain empty or whitespace-only values." The
-- prepared correction's pair constraint checks only NULL vs
-- non-NULL: an empty string '' or a whitespace-only string '   '
-- is NOT NULL, so a published marker with an empty slug or empty
-- evidence would pass the pair constraint and the approved-only
-- constraint on an approved row. Isolation test b1-b4 (see
-- pub-constraint-tests.log) proves this: all four inserts succeed
-- under the prepared correction alone.
--
-- REVISION (owner, 5 Dec 23:34): the value check must reject
-- whitespace-only values including spaces, tabs and newlines.
-- The first draft used btrim(), which trims spaces only, so a
-- tab-only or newline-only value would have passed. The check
-- now uses the regex \S (a non-whitespace character), which
-- covers space, tab, newline, carriage return, form feed and
-- vertical tab. Single backslash, as in migration 03 (a
-- double-backslash version would be broken).
--
-- Change: one new CHECK constraint, submissions_published_values_nonempty.
-- When a published slug is present it must contain a non-whitespace
-- character (matches \S); the same for published_evidence. NULL
-- values are still allowed (the pair constraint forces all three
-- markers NULL together, so a NULL slug always comes with NULL
-- evidence). published_at is a date and cannot be empty, so it needs
-- no value check.
--
-- What it does NOT change: no change to the pair or approved-only
-- constraints, no RLS or grant change, no data rewritten. The
-- dashboard publication workflow is unaffected: it always sets a
-- trimmed non-empty slug and a full-sentence evidence string.
--
-- Dependency: applies AFTER publication-constraint-correction.sql
-- (it references the same columns, but it is independent of the
-- correction's definitions; it only adds a value check).
--
-- Rollback: publication-constraint-amendment-rollback.sql in this
-- directory (drops this one constraint; the correction's constraints
-- stay in place).

begin;

alter table public.submissions
  add constraint submissions_published_values_nonempty
  check ((published_slug is null or published_slug ~ '\S')
         and (published_evidence is null or published_evidence ~ '\S'));

comment on constraint submissions_published_values_nonempty on public.submissions is
  'A published slug or published evidence, when present, must contain a non-whitespace character. Empty or whitespace-only values are rejected.';

commit;

-- Verify with:
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--     where conrelid = 'public.submissions'::regclass
--       and conname = 'submissions_published_values_nonempty';
--   -- expect the constraint present and validated.
--   select count(*) from public.submissions;
--   -- expect the count from before the amendment (rows are kept).
