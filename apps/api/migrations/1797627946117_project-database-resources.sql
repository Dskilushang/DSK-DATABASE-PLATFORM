-- Up Migration

CREATE TABLE public.dsk_project_databases (
  project_id uuid PRIMARY KEY
    REFERENCES public.dsk_projects(id) ON DELETE RESTRICT,
  cluster_id text NOT NULL,
  database_name text NOT NULL UNIQUE,
  runtime_role_name text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'provisioning',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dsk_project_databases_cluster_id_check
    CHECK (
      char_length(cluster_id) BETWEEN 1 AND 63
      AND cluster_id ~ '^[a-z0-9][a-z0-9_-]{0,62}$'
    ),
  CONSTRAINT dsk_project_databases_database_name_check
    CHECK (database_name ~ '^dsk_[0-9a-f]{32}$'),
  CONSTRAINT dsk_project_databases_runtime_role_name_check
    CHECK (runtime_role_name ~ '^dsk_app_[0-9a-f]{32}$'),
  CONSTRAINT dsk_project_databases_status_check
    CHECK (status IN ('provisioning', 'active', 'rotating', 'failed', 'deleting'))
);
CREATE INDEX dsk_project_databases_cluster_status_idx
  ON public.dsk_project_databases (cluster_id, status);
CREATE TRIGGER dsk_project_databases_touch_updated_at
  BEFORE UPDATE ON public.dsk_project_databases
  FOR EACH ROW EXECUTE FUNCTION public.dsk_touch_updated_at();

-- Down Migration

DROP TABLE public.dsk_project_databases;
