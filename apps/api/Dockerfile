FROM node:22-bookworm-slim

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV NEXT_TELEMETRY_DISABLED=1

WORKDIR /workspace

RUN corepack enable

COPY . .
# The migration CLI expects this path; Compose injects the real values as environment variables.
RUN touch /workspace/.env.migrations
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @dsk-platform/api build

ENV NODE_ENV=production
WORKDIR /workspace/apps/api

EXPOSE 4000
CMD ["node", "dist/main.js"]
