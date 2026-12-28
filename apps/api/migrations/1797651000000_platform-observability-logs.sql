-- Up Migration
CREATE TABLE public.dsk_platform_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES public.dsk_users(id) ON DELETE SET NULL,
  level text NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'warning', 'error')),
  category text NOT NULL CHECK (category IN ('technical', 'audit')),
  event text NOT NULL CHECK (length(event) BETWEEN 1 AND 120),
  method text NOT NULL CHECK (method IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD')),
  route text NOT NULL CHECK (length(route) BETWEEN 1 AND 240),
  status_code smallint NOT NULL CHECK (status_code BETWEEN 100 AND 599),
  duration_ms integer NOT NULL CHECK (duration_ms >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dsk_platform_logs_actor_created_idx ON public.dsk_platform_logs (actor_id, created_at DESC, id DESC);
CREATE INDEX dsk_platform_logs_created_idx ON public.dsk_platform_logs (created_at DESC, id DESC);
-- Down Migration
DROP TABLE public.dsk_platform_logs;
