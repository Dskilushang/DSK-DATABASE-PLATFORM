-- Up Migration

CREATE TABLE public.dsk_platform_members (
  user_id uuid PRIMARY KEY
    REFERENCES public.dsk_users(id) ON DELETE RESTRICT,
  role text NOT NULL,
  granted_by_user_id uuid
    REFERENCES public.dsk_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_platform_members_role_check
    CHECK (role IN ('owner', 'admin')),
  CONSTRAINT dsk_platform_members_grantor_check
    CHECK (
      (role = 'owner' AND granted_by_user_id IS NULL)
      OR (role = 'admin' AND granted_by_user_id IS NOT NULL)
    )
);
CREATE UNIQUE INDEX dsk_platform_members_single_owner_idx
  ON public.dsk_platform_members (role)
  WHERE role = 'owner';
CREATE INDEX dsk_platform_members_granted_by_user_id_idx
  ON public.dsk_platform_members (granted_by_user_id)
  WHERE granted_by_user_id IS NOT NULL;

-- Down Migration

DROP TABLE public.dsk_platform_members;
