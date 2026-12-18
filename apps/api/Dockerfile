# syntax=docker/dockerfile:1

# ==============================================================================
# Stage 1: Build @kitchenroof/shared-contracts & @kitchenroof/api
# Node 24 LTS provides built-in `node:sqlite` (zero native compilation).
# Build context MUST be the monorepo root:
#   docker build -f apps/api/Dockerfile -t kitchenroof-api:latest .
# ==============================================================================
FROM node:24-slim AS builder

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared-contracts/package.json ./packages/shared-contracts/package.json
COPY apps/api/package.json ./apps/api/package.json

RUN npm ci \
  --workspace=@kitchenroof/shared-contracts \
  --workspace=@kitchenroof/api \
  --include-workspace-root \
  --ignore-scripts

COPY packages/shared-contracts ./packages/shared-contracts
COPY apps/api ./apps/api

RUN npm run build:contracts && npm run build:api

# ==============================================================================
# Stage 2: Minimal Non-Root Production Runtime
# ==============================================================================
FROM node:24-slim AS runner

WORKDIR /app

ENV NODE_ENV=production \
    PORT=4000 \
    HOST=0.0.0.0 \
    SQLITE_DB_PATH=/app/data/kitchenroof.db \
    MEDIA_LOCAL_DIR=/app/uploads

COPY package.json package-lock.json ./
COPY packages/shared-contracts/package.json ./packages/shared-contracts/package.json
COPY apps/api/package.json ./apps/api/package.json

RUN npm ci \
  --omit=dev \
  --workspace=@kitchenroof/shared-contracts \
  --workspace=@kitchenroof/api \
  --ignore-scripts \
  && npm cache clean --force

COPY --from=builder /app/packages/shared-contracts/dist ./packages/shared-contracts/dist
COPY --from=builder /app/apps/api/dist ./apps/api/dist
# Runtime SQL migrations are read via import.meta.url (`./migrations/001_init.sql`)
COPY --from=builder /app/apps/api/src/db/migrations ./apps/api/dist/db/migrations

RUN mkdir -p /app/data /app/uploads \
  && chown -R node:node /app/data /app/uploads

USER node

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/health/ready').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "--no-warnings=ExperimentalWarning", "apps/api/dist/server.js"]
