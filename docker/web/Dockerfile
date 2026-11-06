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
COPY scripts ./scripts
COPY data/words/cefr-lemmas.csv ./data/words/cefr-lemmas.csv
COPY data/words/SOURCES.txt ./data/words/SOURCES.txt
COPY docker/web/entrypoint.sh /entrypoint.sh

# Ensure `pg` resolves for bootstrap.mjs (standalone trace is not enough).
WORKDIR /app/apps/web
COPY apps/web/package.json ./package.json
RUN npm install pg@8.16.0 --omit=dev --no-package-lock \
  && mkdir -p /app/node_modules \
  && ln -sfn /app/apps/web/node_modules/pg /app/node_modules/pg
WORKDIR /app
RUN chmod +x /entrypoint.sh

EXPOSE 3000
ENTRYPOINT ["/entrypoint.sh"]
