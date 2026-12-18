# syntax=docker/dockerfile:1
FROM node:24.15-alpine@sha256:d1b3b4da11eefd5941e7f0b9cf17783fc99d9c6fc34884a665f40a06dbdfc94f AS base
RUN corepack enable && apk add --no-cache libc6-compat
WORKDIR /repo

FROM base AS build
COPY . .
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile
# Valeurs factices le temps du build seulement (non persistées dans l'image) : toutes les routes sont
# dynamiques, aucune ne touche la base au build, et env.ts est réévalué au démarrage avec les vraies.
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:1/build \
    BETTER_AUTH_SECRET=build-only-placeholder-not-a-secret-000000 \
    BETTER_AUTH_URL=http://localhost:3000 ADMIN_EMAIL_ALLOWLIST=build@invalid \
    ENCRYPTION_MASTER_KEY=build-only-placeholder-not-a-secret-000000000 \
    pnpm --filter @cockpit/web exec next build

FROM node:24.15-alpine@sha256:d1b3b4da11eefd5941e7f0b9cf17783fc99d9c6fc34884a665f40a06dbdfc94f AS run
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "apps/web/server.js"]
