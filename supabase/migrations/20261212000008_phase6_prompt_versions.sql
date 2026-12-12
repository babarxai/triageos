-- TriageOS Phase 6 Migration: allow the v3 evaluation prompt version
-- ---------------------------------------------------------------------------
-- Additive and idempotent. Phase 5 created `eval_runs` with
-- `check (prompt_version in ('v1', 'v2'))`. Phase 6 adds an evaluation-only
-- candidate (`v3`), so the constraint must accept it. Nothing else changes:
-- no ticket, reply, knowledge or prediction data is touched, and expected
-- labels remain in `eval_run_items`.
--
-- Run this after `20261212000007_phase5_eval.sql`.
-- ---------------------------------------------------------------------------

begin;

alter table public.eval_runs
  drop constraint if exists eval_runs_prompt_version_check;

alter table public.eval_runs
  add constraint eval_runs_prompt_version_check
  check (prompt_version in ('v1', 'v2', 'v3'));

notify pgrst, 'reload schema';

commit;
