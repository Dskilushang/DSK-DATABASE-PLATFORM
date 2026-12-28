FROM node:22-bookworm-slim

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV NEXT_TELEMETRY_DISABLED=1

WORKDIR /workspace

RUN corepack enable

COPY . .
RUN pnpm install --frozen-lockfile

ARG DSK_API_PROXY_ORIGIN=http://api:4000
ENV DSK_API_PROXY_ORIGIN=$DSK_API_PROXY_ORIGIN

RUN pnpm --filter @dsk-platform/console build

ENV NODE_ENV=production
WORKDIR /workspace/apps/console

EXPOSE 3000
CMD ["pnpm", "start"]
