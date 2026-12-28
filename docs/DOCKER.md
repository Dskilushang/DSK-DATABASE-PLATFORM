# Docker runtime

## Scope

The repository provides a Docker-based local runtime for the DSK control plane:

- PostgreSQL 17 for the control-plane database.
- A one-shot migration container that applies pending migrations before the API starts.
- The NestJS API.
- The Next.js developer console.

This is a self-hostable application stack, not a free cloud host. Docker Engine and Docker Compose do not supply compute, electricity, Internet connectivity, DNS, TLS certificates, backups, or operational monitoring.

## Requirements

- Docker Engine with the Compose plugin.
- At least 4 GB RAM recommended for building the workspace images.
- A machine with enough free disk space for images, dependencies, and PostgreSQL data.

## Local start

```bash
cp .env.example .env
cp .env.migrations.example .env.migrations
docker compose config
docker compose up --build -d
docker compose ps
```

Open the console at http://localhost:3000. The API is available locally at http://localhost:4000/v1. PostgreSQL is published only on loopback at 127.0.0.1:5432 for local administration.

The Compose stack overrides the host-based DATABASE_URL with the internal PostgreSQL service address. The console's Next.js rewrite is configured at image-build time to reach the API over the Compose network.

The migration service runs as a one-shot dependency. It must complete successfully before the API starts. To inspect migration output:

```bash
docker compose logs migrate
docker compose logs -f api console
```

## Stop and data persistence

```bash
docker compose down
```

The named volume `dsk_platform_pgdata` is retained. To permanently delete the local database volume and all its data, use:

```bash
docker compose down -v
```

The second command is destructive. Do not run it against a server containing data that must be kept.

## Credentials and project database provisioning

The example PostgreSQL password is for local development only. Replace it with a long random value before exposing any service beyond loopback. Keep real `.env` and `.env.migrations` files out of Git.

Project-database provisioning is not enabled automatically by the local stack. It requires a separate maintenance-database URL, a dedicated non-superuser provisioner role with the documented CREATEDB/CREATEROLE privileges, a cluster ID, and a separate 32-byte credential-encryption key. Follow [DATABASE-MIGRATIONS.md](DATABASE-MIGRATIONS.md). Do not give the API a PostgreSQL superuser credential.

## Production boundary

This Compose file is a local self-hosting and integration-test baseline. It is not yet a complete public production deployment. Before public exposure, the deployment must add and validate:

- A production environment file and secret injection, including SMTP for native email verification and recovery.
- A TLS reverse proxy and a real domain.
- A firewall and private PostgreSQL networking.
- A tested backup and restore process, including off-machine copies.
- Monitoring, alerting, log retention, resource limits, and incident procedures.
- A reviewed non-superuser control-plane role and separate project-database provisioner role.
- Browser E2E, load, security, and recovery tests.

Do not publish PostgreSQL or the API's internal port directly to the public Internet. Do not treat a successful image build or `docker compose up` as proof of production readiness.
