# syntax=docker/dockerfile:1

# ==============================================================================
# Stage 1: Build standalone @kitchenroof/api (with vendored ./shared-contracts)
# Build context is the `backend/` directory:
#   docker build -f Dockerfile -t kitchenroof-api:latest .
# ==============================================================================
FROM node:24-slim AS builder

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json tsconfig.json ./
COPY shared-contracts ./shared-contracts

RUN npm ci --ignore-scripts

COPY src ./src

RUN npm run build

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
COPY shared-contracts/package.json ./shared-contracts/package.json

RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY --from=builder /app/shared-contracts/dist ./shared-contracts/dist
COPY --from=builder /app/dist ./dist
# Runtime SQL migrations are read via import.meta.url (`./migrations/001_init.sql`)
COPY --from=builder /app/src/db/migrations ./dist/db/migrations

RUN mkdir -p /app/data /app/uploads \
  && chown -R node:node /app/data /app/uploads

USER node

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/health/ready').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "--no-warnings=ExperimentalWarning", "dist/server.js"]
