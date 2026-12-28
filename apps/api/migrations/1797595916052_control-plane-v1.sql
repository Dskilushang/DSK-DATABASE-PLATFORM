-- Up Migration

CREATE OR REPLACE FUNCTION public.dsk_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$function$;

CREATE TABLE public.dsk_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_users_status_check CHECK (status IN ('active', 'suspended'))
);

CREATE TABLE public.dsk_user_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.dsk_users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_subject text NOT NULL,
  email text,
  email_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_user_identities_provider_check
    CHECK (provider ~ '^[a-z][a-z0-9_-]{0,31}$'),
  CONSTRAINT dsk_user_identities_subject_check
    CHECK (char_length(btrim(provider_subject)) BETWEEN 1 AND 255),
  CONSTRAINT dsk_user_identities_email_check
    CHECK (email IS NULL OR char_length(btrim(email)) BETWEEN 1 AND 320),
  CONSTRAINT dsk_user_identities_verified_email_check
    CHECK (email_verified_at IS NULL OR email IS NOT NULL),
  CONSTRAINT dsk_user_identities_provider_subject_key
    UNIQUE (provider, provider_subject)
);
CREATE INDEX dsk_user_identities_user_id_idx
  ON public.dsk_user_identities (user_id);

CREATE TABLE public.dsk_organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_organizations_name_check
    CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  CONSTRAINT dsk_organizations_slug_check
    CHECK (
      char_length(slug) BETWEEN 1 AND 63
      AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    ),
  CONSTRAINT dsk_organizations_slug_key UNIQUE (slug)
);

CREATE TABLE public.dsk_organization_members (
  organization_id uuid NOT NULL
    REFERENCES public.dsk_organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL
    REFERENCES public.dsk_users(id) ON DELETE RESTRICT,
  role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_organization_members_pkey
    PRIMARY KEY (organization_id, user_id),
  CONSTRAINT dsk_organization_members_role_check
    CHECK (role IN ('owner', 'admin', 'member'))
);
CREATE INDEX dsk_organization_members_user_id_idx
  ON public.dsk_organization_members (user_id);
CREATE UNIQUE INDEX dsk_organization_members_one_owner_idx
  ON public.dsk_organization_members (organization_id)
  WHERE role = 'owner';

CREATE TABLE public.dsk_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL
    REFERENCES public.dsk_organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_projects_name_check
    CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  CONSTRAINT dsk_projects_slug_check
    CHECK (
      char_length(slug) BETWEEN 1 AND 63
      AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    ),
  CONSTRAINT dsk_projects_status_check
    CHECK (status IN ('pending', 'provisioning', 'active', 'suspended', 'deleting', 'failed')),
  CONSTRAINT dsk_projects_organization_slug_key
    UNIQUE (organization_id, slug),
  CONSTRAINT dsk_projects_organization_id_id_key
    UNIQUE (organization_id, id)
);

CREATE TABLE public.dsk_project_members (
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_project_members_pkey PRIMARY KEY (project_id, user_id),
  CONSTRAINT dsk_project_members_project_fkey
    FOREIGN KEY (organization_id, project_id)
    REFERENCES public.dsk_projects (organization_id, id) ON DELETE CASCADE,
  CONSTRAINT dsk_project_members_organization_member_fkey
    FOREIGN KEY (organization_id, user_id)
    REFERENCES public.dsk_organization_members (organization_id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT dsk_project_members_role_check
    CHECK (role IN ('admin', 'developer', 'viewer'))
);
CREATE INDEX dsk_project_members_organization_user_idx
  ON public.dsk_project_members (organization_id, user_id);

CREATE OR REPLACE FUNCTION public.dsk_assert_organization_has_owner(
  target_organization_id uuid
)
RETURNS void
LANGUAGE plpgsql
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.dsk_organizations
    WHERE id = target_organization_id
  ) AND NOT EXISTS (
    SELECT 1
    FROM public.dsk_organization_members
    WHERE organization_id = target_organization_id
      AND role = 'owner'
  ) THEN
    RAISE EXCEPTION 'Organization % must have an owner membership', target_organization_id
      USING ERRCODE = '23514',
        CONSTRAINT = 'dsk_organizations_owner_required';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dsk_check_organization_owner_after_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM public.dsk_assert_organization_has_owner(NEW.id);
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dsk_check_organization_owner_after_membership_change()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
DECLARE
  target_organization_id uuid;
BEGIN
  IF TG_OP = 'UPDATE'
    AND OLD.organization_id IS DISTINCT FROM NEW.organization_id THEN
    PERFORM public.dsk_assert_organization_has_owner(OLD.organization_id);
  END IF;

  IF TG_OP = 'DELETE' THEN
    target_organization_id := OLD.organization_id;
  ELSE
    target_organization_id := NEW.organization_id;
  END IF;

  PERFORM public.dsk_assert_organization_has_owner(target_organization_id);
  RETURN NULL;
END;
$function$;

CREATE CONSTRAINT TRIGGER dsk_organizations_owner_required
  AFTER INSERT ON public.dsk_organizations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.dsk_check_organization_owner_after_insert();

CREATE CONSTRAINT TRIGGER dsk_organization_members_owner_required
  AFTER INSERT OR UPDATE OR DELETE ON public.dsk_organization_members
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.dsk_check_organization_owner_after_membership_change();

CREATE TRIGGER dsk_users_touch_updated_at
  BEFORE UPDATE ON public.dsk_users
  FOR EACH ROW EXECUTE FUNCTION public.dsk_touch_updated_at();
CREATE TRIGGER dsk_user_identities_touch_updated_at
  BEFORE UPDATE ON public.dsk_user_identities
  FOR EACH ROW EXECUTE FUNCTION public.dsk_touch_updated_at();
CREATE TRIGGER dsk_organizations_touch_updated_at
  BEFORE UPDATE ON public.dsk_organizations
  FOR EACH ROW EXECUTE FUNCTION public.dsk_touch_updated_at();
CREATE TRIGGER dsk_organization_members_touch_updated_at
  BEFORE UPDATE ON public.dsk_organization_members
  FOR EACH ROW EXECUTE FUNCTION public.dsk_touch_updated_at();
CREATE TRIGGER dsk_projects_touch_updated_at
  BEFORE UPDATE ON public.dsk_projects
  FOR EACH ROW EXECUTE FUNCTION public.dsk_touch_updated_at();
CREATE TRIGGER dsk_project_members_touch_updated_at
  BEFORE UPDATE ON public.dsk_project_members
  FOR EACH ROW EXECUTE FUNCTION public.dsk_touch_updated_at();

-- Down Migration

DROP TABLE public.dsk_project_members;
DROP TABLE public.dsk_projects;
DROP TABLE public.dsk_organization_members;
DROP TABLE public.dsk_organizations;
DROP TABLE public.dsk_user_identities;
DROP TABLE public.dsk_users;

DROP FUNCTION public.dsk_check_organization_owner_after_membership_change();
DROP FUNCTION public.dsk_check_organization_owner_after_insert();
DROP FUNCTION public.dsk_assert_organization_has_owner(uuid);
DROP FUNCTION public.dsk_touch_updated_at();
