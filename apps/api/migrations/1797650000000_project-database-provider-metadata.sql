-- Up Migration

ALTER TABLE public.dsk_project_databases
  ADD COLUMN provider text NOT NULL DEFAULT 'postgres',
  ADD COLUMN neon_project_id text,
  ADD COLUMN neon_branch_id text,
  ADD COLUMN owner_role_name text;

ALTER TABLE public.dsk_project_databases
  ADD CONSTRAINT dsk_project_databases_provider_check
    CHECK (provider IN ('postgres', 'neon')),
  ADD CONSTRAINT dsk_project_databases_neon_project_id_check
    CHECK (
      (provider = 'neon' AND (
        (status IN ('provisioning', 'failed') AND neon_project_id IS NULL
          AND neon_branch_id IS NULL AND owner_role_name IS NULL)
        OR
        (neon_project_id IS NOT NULL
          AND neon_project_id ~ '^[a-z0-9-]{8,64}
      OR
      (provider = 'postgres' AND neon_project_id IS NULL
        AND neon_branch_id IS NULL AND owner_role_name IS NULL)
    );

CREATE UNIQUE INDEX dsk_project_databases_neon_project_id_idx
  ON public.dsk_project_databases (neon_project_id)
  WHERE neon_project_id IS NOT NULL;

-- Down Migration

DROP INDEX public.dsk_project_databases_neon_project_id_idx;
ALTER TABLE public.dsk_project_databases
  DROP CONSTRAINT dsk_project_databases_neon_project_id_check,
  DROP CONSTRAINT dsk_project_databases_provider_check,
  DROP COLUMN owner_role_name,
  DROP COLUMN neon_branch_id,
  DROP COLUMN neon_project_id,
  DROP COLUMN provider;

          AND neon_branch_id IS NOT NULL
          AND neon_branch_id ~ '^[a-z0-9-]{8,64}
      OR
      (provider = 'postgres' AND neon_project_id IS NULL
        AND neon_branch_id IS NULL AND owner_role_name IS NULL)
    );

CREATE UNIQUE INDEX dsk_project_databases_neon_project_id_idx
  ON public.dsk_project_databases (neon_project_id)
  WHERE neon_project_id IS NOT NULL;

-- Down Migration

DROP INDEX public.dsk_project_databases_neon_project_id_idx;
ALTER TABLE public.dsk_project_databases
  DROP CONSTRAINT dsk_project_databases_neon_project_id_check,
  DROP CONSTRAINT dsk_project_databases_provider_check,
  DROP COLUMN owner_role_name,
  DROP COLUMN neon_branch_id,
  DROP COLUMN neon_project_id,
  DROP COLUMN provider;

          AND owner_role_name IS NOT NULL
          AND owner_role_name ~ '^[a-z_][a-z0-9_]{0,62}
      OR
      (provider = 'postgres' AND neon_project_id IS NULL
        AND neon_branch_id IS NULL AND owner_role_name IS NULL)
    );

CREATE UNIQUE INDEX dsk_project_databases_neon_project_id_idx
  ON public.dsk_project_databases (neon_project_id)
  WHERE neon_project_id IS NOT NULL;

-- Down Migration

DROP INDEX public.dsk_project_databases_neon_project_id_idx;
ALTER TABLE public.dsk_project_databases
  DROP CONSTRAINT dsk_project_databases_neon_project_id_check,
  DROP CONSTRAINT dsk_project_databases_provider_check,
  DROP COLUMN owner_role_name,
  DROP COLUMN neon_branch_id,
  DROP COLUMN neon_project_id,
  DROP COLUMN provider;
)
      ))
      OR
      (provider = 'postgres' AND neon_project_id IS NULL
        AND neon_branch_id IS NULL AND owner_role_name IS NULL)
    );

CREATE UNIQUE INDEX dsk_project_databases_neon_project_id_idx
  ON public.dsk_project_databases (neon_project_id)
  WHERE neon_project_id IS NOT NULL;

-- Down Migration

DROP INDEX public.dsk_project_databases_neon_project_id_idx;
ALTER TABLE public.dsk_project_databases
  DROP CONSTRAINT dsk_project_databases_neon_project_id_check,
  DROP CONSTRAINT dsk_project_databases_provider_check,
  DROP COLUMN owner_role_name,
  DROP COLUMN neon_branch_id,
  DROP COLUMN neon_project_id,
  DROP COLUMN provider;
