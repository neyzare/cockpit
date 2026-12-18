# syntax=docker/dockerfile:1
FROM node:24.15-alpine@sha256:d1b3b4da11eefd5941e7f0b9cf17783fc99d9c6fc34884a665f40a06dbdfc94f AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile --filter @cockpit/worker...
RUN pnpm --filter @cockpit/worker build

FROM node:24.15-alpine@sha256:d1b3b4da11eefd5941e7f0b9cf17783fc99d9c6fc34884a665f40a06dbdfc94f AS run
ENV NODE_ENV=production PORT=3001
# Les paquets internes sont livrés en TypeScript et exécutés nativement par Node 24 (types effacés),
# ce que Node refuse sous node_modules : on garde donc la structure du monorepo (liens pnpm vers packages/).
# ponytail: image avec les devDependencies, ~+150 Mo ; compiler les paquets internes si la taille compte.
WORKDIR /repo
COPY --from=build --chown=node:node /repo ./
USER node
WORKDIR /repo/apps/worker
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:3001/health || exit 1
CMD ["node", "dist/main.js"]
