-- Up Migration
ALTER TABLE public.dsk_platform_logs
  DROP CONSTRAINT dsk_platform_logs_category_check;
ALTER TABLE public.dsk_platform_logs
  ADD CONSTRAINT dsk_platform_logs_category_check
  CHECK (category IN ('technical', 'audit', 'operational'));

ALTER TABLE public.dsk_platform_logs
  ADD COLUMN organization_id uuid REFERENCES public.dsk_organizations(id) ON DELETE SET NULL,
  ADD COLUMN project_id uuid REFERENCES public.dsk_projects(id) ON DELETE SET NULL,
  ADD COLUMN error_code text CHECK (error_code IS NULL OR length(error_code) BETWEEN 1 AND 80);

CREATE INDEX dsk_platform_logs_project_created_idx
  ON public.dsk_platform_logs (project_id, created_at DESC, id DESC)
  WHERE project_id IS NOT NULL;

-- Down Migration
-- Operational events require the expanded category constraint. Remove only
-- those newly introduced rows before restoring the previous schema contract.
DELETE FROM public.dsk_platform_logs WHERE category = 'operational';
DROP INDEX dsk_platform_logs_project_created_idx;
ALTER TABLE public.dsk_platform_logs
  DROP COLUMN error_code,
  DROP COLUMN project_id,
  DROP COLUMN organization_id;
ALTER TABLE public.dsk_platform_logs
  DROP CONSTRAINT dsk_platform_logs_category_check;
ALTER TABLE public.dsk_platform_logs
  ADD CONSTRAINT dsk_platform_logs_category_check
  CHECK (category IN ('technical', 'audit'));
