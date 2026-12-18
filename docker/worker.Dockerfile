# syntax=docker/dockerfile:1
FROM node:24.15-alpine@sha256:d1b3b4da11eefd5941e7f0b9cf17783fc99d9c6fc34884a665f40a06dbdfc94f AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile --filter @cockpit/worker...
RUN pnpm --filter @cockpit/worker build
# L'étape "build" garde prisma (CLI) : c'est elle que le service migrate utilise.

# Installation propre des seules dépendances de production, puis client Prisma généré et code compilé repris de build
FROM node:24.15-alpine@sha256:d1b3b4da11eefd5941e7f0b9cf17783fc99d9c6fc34884a665f40a06dbdfc94f AS prod
RUN corepack enable
WORKDIR /repo
COPY . .
RUN --mount=type=cache,target=/root/.local/share/pnpm/store CI=true pnpm install --prod --frozen-lockfile --ignore-scripts --filter @cockpit/worker...
COPY --from=build /repo/packages/db/src/generated ./packages/db/src/generated
COPY --from=build /repo/apps/worker/dist ./apps/worker/dist

FROM node:24.15-alpine@sha256:d1b3b4da11eefd5941e7f0b9cf17783fc99d9c6fc34884a665f40a06dbdfc94f AS run
ENV NODE_ENV=production PORT=3001
# Les paquets internes sont livrés en TypeScript et exécutés nativement par Node 24 (types effacés),
# ce que Node refuse sous node_modules : on garde donc la structure du monorepo (liens pnpm vers packages/).
WORKDIR /repo
COPY --from=prod --chown=node:node /repo/package.json ./
COPY --from=prod --chown=node:node /repo/node_modules ./node_modules
COPY --from=prod --chown=node:node /repo/packages ./packages
COPY --from=prod --chown=node:node /repo/apps/worker/package.json ./apps/worker/package.json
COPY --from=prod --chown=node:node /repo/apps/worker/node_modules ./apps/worker/node_modules
COPY --from=prod --chown=node:node /repo/apps/worker/dist ./apps/worker/dist
USER node
WORKDIR /repo/apps/worker
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:3001/health || exit 1
CMD ["node", "dist/main.js"]
