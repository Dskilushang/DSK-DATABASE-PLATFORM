-- Up Migration

ALTER TABLE public.dsk_user_identities
  ADD COLUMN status text NOT NULL DEFAULT 'active';
ALTER TABLE public.dsk_user_identities
  ADD CONSTRAINT dsk_user_identities_status_check
  CHECK (status IN ('active', 'revoked'));

CREATE TABLE public.dsk_user_password_credentials (
  user_id uuid PRIMARY KEY
    REFERENCES public.dsk_users(id) ON DELETE CASCADE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  password_changed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_user_password_credentials_hash_check
    CHECK (char_length(password_hash) BETWEEN 50 AND 200)
);
CREATE TRIGGER dsk_user_password_credentials_touch_updated_at
  BEFORE UPDATE ON public.dsk_user_password_credentials
  FOR EACH ROW EXECUTE FUNCTION public.dsk_touch_updated_at();

CREATE TABLE public.dsk_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL
    REFERENCES public.dsk_users(id) ON DELETE CASCADE,
  access_token_hash bytea NOT NULL UNIQUE,
  access_expires_at timestamptz NOT NULL,
  refresh_expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT dsk_sessions_access_token_hash_check
    CHECK (octet_length(access_token_hash) = 32),
  CONSTRAINT dsk_sessions_expiry_check
    CHECK (access_expires_at > created_at AND refresh_expires_at > access_expires_at)
);
CREATE INDEX dsk_sessions_user_active_idx
  ON public.dsk_sessions (user_id, created_at DESC)
  WHERE revoked_at IS NULL;
CREATE INDEX dsk_sessions_expiry_idx
  ON public.dsk_sessions (access_expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE public.dsk_session_refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL
    REFERENCES public.dsk_sessions(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT dsk_session_refresh_tokens_hash_check
    CHECK (octet_length(token_hash) = 32)
);
CREATE INDEX dsk_session_refresh_tokens_session_idx
  ON public.dsk_session_refresh_tokens (session_id, created_at DESC);
CREATE INDEX dsk_session_refresh_tokens_expiry_idx
  ON public.dsk_session_refresh_tokens (expires_at)
  WHERE used_at IS NULL AND revoked_at IS NULL;

CREATE TABLE public.dsk_auth_action_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id uuid NOT NULL
    REFERENCES public.dsk_user_identities(id) ON DELETE CASCADE,
  purpose text NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz,
  CONSTRAINT dsk_auth_action_tokens_purpose_check
    CHECK (purpose IN ('verify_email', 'password_recovery')),
  CONSTRAINT dsk_auth_action_tokens_hash_check
    CHECK (octet_length(token_hash) = 32)
);
CREATE INDEX dsk_auth_action_tokens_identity_idx
  ON public.dsk_auth_action_tokens (identity_id, purpose, created_at DESC);
CREATE INDEX dsk_auth_action_tokens_expiry_idx
  ON public.dsk_auth_action_tokens (expires_at)
  WHERE consumed_at IS NULL;

CREATE TABLE public.dsk_auth_rate_limits (
  action text NOT NULL,
  subject_hash bytea NOT NULL,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  blocked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_auth_rate_limits_pkey PRIMARY KEY (action, subject_hash),
  CONSTRAINT dsk_auth_rate_limits_action_check
    CHECK (action IN ('login', 'verification', 'password_recovery')),
  CONSTRAINT dsk_auth_rate_limits_subject_hash_check
    CHECK (octet_length(subject_hash) = 32),
  CONSTRAINT dsk_auth_rate_limits_attempts_check CHECK (attempts >= 0)
);
CREATE INDEX dsk_auth_rate_limits_updated_idx
  ON public.dsk_auth_rate_limits (updated_at);

-- Down Migration

DROP TABLE public.dsk_auth_rate_limits;
DROP TABLE public.dsk_auth_action_tokens;
DROP TABLE public.dsk_session_refresh_tokens;
DROP TABLE public.dsk_sessions;
DROP TABLE public.dsk_user_password_credentials;
ALTER TABLE public.dsk_user_identities
  DROP CONSTRAINT dsk_user_identities_status_check;
ALTER TABLE public.dsk_user_identities
  DROP COLUMN status;
