-- Up Migration
-- Preserve application security history against mutation and parent deletion.
CREATE OR REPLACE FUNCTION public.dsk_reject_application_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION 'Application audit records are immutable'
    USING ERRCODE = '55000';
END;
$function$;

CREATE TRIGGER dsk_application_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.dsk_application_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.dsk_reject_application_audit_mutation();

ALTER TABLE public.dsk_application_audit_logs
  DROP CONSTRAINT dsk_application_audit_logs_application_id_fkey;

ALTER TABLE public.dsk_application_audit_logs
  ADD CONSTRAINT dsk_application_audit_logs_application_id_fkey
  FOREIGN KEY (application_id)
  REFERENCES public.dsk_applications(id)
  ON DELETE RESTRICT;

-- Down Migration
ALTER TABLE public.dsk_application_audit_logs
  DROP CONSTRAINT dsk_application_audit_logs_application_id_fkey;

ALTER TABLE public.dsk_application_audit_logs
  ADD CONSTRAINT dsk_application_audit_logs_application_id_fkey
  FOREIGN KEY (application_id)
  REFERENCES public.dsk_applications(id)
  ON DELETE CASCADE;

DROP TRIGGER dsk_application_audit_logs_immutable
  ON public.dsk_application_audit_logs;
DROP FUNCTION public.dsk_reject_application_audit_mutation();
