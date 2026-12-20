-- Up Migration

ALTER TABLE public.dsk_project_databases
  ADD COLUMN credential_ciphertext bytea,
  ADD COLUMN credential_nonce bytea,
  ADD COLUMN credential_auth_tag bytea,
  ADD COLUMN credential_key_version smallint,
  ADD COLUMN credential_encrypted_at timestamptz,
  ADD CONSTRAINT dsk_project_databases_credential_ciphertext_check
    CHECK (
      (
        credential_ciphertext IS NULL
        AND credential_nonce IS NULL
        AND credential_auth_tag IS NULL
        AND credential_key_version IS NULL
        AND credential_encrypted_at IS NULL
      )
      OR (
        credential_ciphertext IS NOT NULL
        AND octet_length(credential_ciphertext) > 0
        AND credential_nonce IS NOT NULL
        AND octet_length(credential_nonce) = 12
        AND credential_auth_tag IS NOT NULL
        AND octet_length(credential_auth_tag) = 16
        AND credential_key_version IS NOT NULL
        AND credential_key_version = 1
        AND credential_encrypted_at IS NOT NULL
      )
    );

CREATE TABLE public.dsk_project_query_usage (
  project_id uuid PRIMARY KEY
    REFERENCES public.dsk_projects(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  request_count bigint NOT NULL DEFAULT 0,
  rows_returned bigint NOT NULL DEFAULT 0,
  response_bytes bigint NOT NULL DEFAULT 0,
  failed_requests bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_project_query_usage_counts_check
    CHECK (
      request_count >= 0
      AND rows_returned >= 0
      AND response_bytes >= 0
      AND failed_requests >= 0
    )
);

CREATE TRIGGER dsk_project_query_usage_touch_updated_at
  BEFORE UPDATE ON public.dsk_project_query_usage
  FOR EACH ROW EXECUTE FUNCTION public.dsk_touch_updated_at();

-- Down Migration

DROP TABLE public.dsk_project_query_usage;
ALTER TABLE public.dsk_project_databases
  DROP CONSTRAINT dsk_project_databases_credential_ciphertext_check,
  DROP COLUMN credential_encrypted_at,
  DROP COLUMN credential_key_version,
  DROP COLUMN credential_auth_tag,
  DROP COLUMN credential_nonce,
  DROP COLUMN credential_ciphertext;
