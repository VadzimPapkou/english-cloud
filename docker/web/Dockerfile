FROM node:22-bookworm-slim AS deps
WORKDIR /app/apps/web
COPY apps/web/package.json ./
RUN npm install

FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/apps/web/node_modules ./apps/web/node_modules
COPY apps/web ./apps/web
COPY scripts ./scripts
COPY package.json ./
WORKDIR /app/apps/web
ENV NEXT_TELEMETRY_DISABLED=1 \
    DOCKER=1
RUN npm run build

FROM node:22-bookworm-slim AS runner
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-pip ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    PROJECT_ROOT=/app

COPY --from=builder /app/apps/web/.next/standalone ./
COPY --from=builder /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder /app/apps/web/public ./apps/web/public
# standalone may omit pg; entrypoint + seed need it
COPY --from=builder /app/apps/web/node_modules/pg ./apps/web/node_modules/pg
COPY --from=builder /app/apps/web/node_modules/pg-cloudflare ./apps/web/node_modules/pg-cloudflare
COPY --from=builder /app/apps/web/node_modules/pg-connection-string ./apps/web/node_modules/pg-connection-string
COPY --from=builder /app/apps/web/node_modules/pg-pool ./apps/web/node_modules/pg-pool
COPY --from=builder /app/apps/web/node_modules/pg-protocol ./apps/web/node_modules/pg-protocol
COPY --from=builder /app/apps/web/node_modules/pg-types ./apps/web/node_modules/pg-types
COPY --from=builder /app/apps/web/node_modules/pgpass ./apps/web/node_modules/pgpass
COPY --from=builder /app/apps/web/node_modules/postgres-array ./apps/web/node_modules/postgres-array
COPY --from=builder /app/apps/web/node_modules/postgres-bytea ./apps/web/node_modules/postgres-bytea
COPY --from=builder /app/apps/web/node_modules/postgres-date ./apps/web/node_modules/postgres-date
COPY --from=builder /app/apps/web/node_modules/postgres-interval ./apps/web/node_modules/postgres-interval
COPY --from=builder /app/apps/web/node_modules/split2 ./apps/web/node_modules/split2
COPY --from=builder /app/apps/web/node_modules/xtend ./apps/web/node_modules/xtend
COPY scripts ./scripts
COPY data/words/cefr-lemmas.csv ./data/words/cefr-lemmas.csv
COPY data/words/SOURCES.txt ./data/words/SOURCES.txt
COPY docker/web/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 3000
ENTRYPOINT ["/entrypoint.sh"]
