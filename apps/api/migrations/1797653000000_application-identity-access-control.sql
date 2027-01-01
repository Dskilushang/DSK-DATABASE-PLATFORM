-- Up Migration
-- Application-scoped identity, roles, permissions and immutable security audit.
-- This is control-plane metadata only; it does not alter customer databases.

CREATE TABLE public.dsk_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  owner_user_id uuid NOT NULL REFERENCES public.dsk_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_applications_slug_check
    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 2 AND 63),
  CONSTRAINT dsk_applications_name_check
    CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  CONSTRAINT dsk_applications_status_check
    CHECK (status IN ('active', 'suspended', 'archived')),
  CONSTRAINT dsk_applications_slug_key UNIQUE (slug),
  CONSTRAINT dsk_applications_id_owner_key UNIQUE (id, owner_user_id)
);

CREATE TABLE public.dsk_application_members (
  application_id uuid NOT NULL REFERENCES public.dsk_applications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.dsk_users(id) ON DELETE RESTRICT,
  membership_role text NOT NULL DEFAULT 'member',
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (application_id, user_id),
  CONSTRAINT dsk_application_members_role_check
    CHECK (membership_role IN ('admin', 'member')),
  CONSTRAINT dsk_application_members_status_check
    CHECK (status IN ('active', 'suspended'))
);
CREATE INDEX dsk_application_members_user_idx
  ON public.dsk_application_members (user_id, status, application_id);

-- Role names are scoped to one application. System roles are protected from deletion.
CREATE TABLE public.dsk_application_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.dsk_applications(id) ON DELETE CASCADE,
  slug text NOT NULL,
  name text NOT NULL,
  description text,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_application_roles_slug_check
    CHECK (slug ~ '^[a-z][a-z0-9_-]{1,47}$'),
  CONSTRAINT dsk_application_roles_name_check
    CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  CONSTRAINT dsk_application_roles_app_slug_key UNIQUE (application_id, slug),
  CONSTRAINT dsk_application_roles_app_id_key UNIQUE (application_id, id)
);

-- Permission definitions are global and reusable; grants remain application-scoped.
CREATE TABLE public.dsk_application_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  description text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_application_permissions_slug_check
    CHECK (slug ~ '^[a-z][a-z0-9_-]*[.][a-z][a-z0-9_.-]*$'),
  CONSTRAINT dsk_application_permissions_description_check
    CHECK (char_length(btrim(description)) BETWEEN 3 AND 240)
);

CREATE TABLE public.dsk_application_role_permissions (
  application_id uuid NOT NULL,
  role_id uuid NOT NULL,
  permission_id uuid NOT NULL REFERENCES public.dsk_application_permissions(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT dsk_application_role_permissions_role_fkey
    FOREIGN KEY (application_id, role_id)
    REFERENCES public.dsk_application_roles(application_id, id) ON DELETE CASCADE
);
CREATE INDEX dsk_application_role_permissions_permission_idx
  ON public.dsk_application_role_permissions (permission_id);

CREATE TABLE public.dsk_application_user_roles (
  application_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role_id uuid NOT NULL,
  assigned_by uuid REFERENCES public.dsk_users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  PRIMARY KEY (application_id, user_id, role_id),
  CONSTRAINT dsk_application_user_roles_member_fkey
    FOREIGN KEY (application_id, user_id)
    REFERENCES public.dsk_application_members(application_id, user_id) ON DELETE CASCADE,
  CONSTRAINT dsk_application_user_roles_role_fkey
    FOREIGN KEY (application_id, role_id)
    REFERENCES public.dsk_application_roles(application_id, id) ON DELETE CASCADE,
  CONSTRAINT dsk_application_user_roles_expiry_check
    CHECK (expires_at IS NULL OR expires_at > assigned_at)
);
CREATE INDEX dsk_application_user_roles_user_idx
  ON public.dsk_application_user_roles (application_id, user_id, expires_at);

CREATE TABLE public.dsk_application_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.dsk_applications(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES public.dsk_users(id) ON DELETE SET NULL,
  subject_user_id uuid REFERENCES public.dsk_users(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_application_audit_event_check
    CHECK (event_type ~ '^[a-z][a-z0-9_.-]{1,95}$'),
  CONSTRAINT dsk_application_audit_resource_check
    CHECK (resource_type ~ '^[a-z][a-z0-9_.-]{1,63}$'),
  CONSTRAINT dsk_application_audit_metadata_check
    CHECK (pg_column_size(metadata) <= 8192)
);
CREATE INDEX dsk_application_audit_logs_app_created_idx
  ON public.dsk_application_audit_logs (application_id, created_at DESC);
CREATE INDEX dsk_application_audit_logs_subject_idx
  ON public.dsk_application_audit_logs (application_id, subject_user_id, created_at DESC);

CREATE TRIGGER dsk_applications_touch_updated_at
  BEFORE UPDATE ON public.dsk_applications
  FOR EACH ROW EXECUTE FUNCTION public.dsk_touch_updated_at();
CREATE TRIGGER dsk_application_members_touch_updated_at
  BEFORE UPDATE ON public.dsk_application_members
  FOR EACH ROW EXECUTE FUNCTION public.dsk_touch_updated_at();
CREATE TRIGGER dsk_application_roles_touch_updated_at
  BEFORE UPDATE ON public.dsk_application_roles
  FOR EACH ROW EXECUTE FUNCTION public.dsk_touch_updated_at();

INSERT INTO public.dsk_application_permissions (slug, description) VALUES
  ('profile.read', 'Read application user profiles'),
  ('profile.update_own', 'Update the authenticated user profile'),
  ('artist.manage_own', 'Manage the authenticated artist profile'),
  ('media.read', 'Read media catalog entries'),
  ('media.publish_own', 'Publish media owned by the authenticated user'),
  ('media.moderate', 'Review and moderate submitted media'),
  ('artist.moderate', 'Review and moderate artist profiles'),
  ('subscription.read_own', 'Read own subscriptions'),
  ('subscription.manage', 'Manage application subscriptions'),
  ('payment.read', 'Read payment transactions'),
  ('payment.verify', 'Verify and reconcile payment transactions'),
  ('campaign.manage_own', 'Manage own promotion campaigns'),
  ('application.members.manage', 'Manage application members and roles'),
  ('application.settings.manage', 'Manage application settings'),
  ('audit.read', 'Read application security audit events')
ON CONFLICT (slug) DO NOTHING;

-- Down Migration
DROP TABLE public.dsk_application_audit_logs;
DROP TABLE public.dsk_application_user_roles;
DROP TABLE public.dsk_application_role_permissions;
DROP TABLE public.dsk_application_permissions;
DROP TABLE public.dsk_application_roles;
DROP TABLE public.dsk_application_members;
DROP TABLE public.dsk_applications;
