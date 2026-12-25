# One small server that runs everything: PostgreSQL, Kafka, the API and the AI worker.
# This keeps the hosting cost near zero. compose.yaml shows the parts running separately.

FROM node:24-alpine AS packages
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/events/package.json packages/events/
COPY packages/platform/package.json packages/platform/
COPY apps/api/package.json apps/api/
COPY apps/ai-worker/package.json apps/ai-worker/
COPY apps/web/package.json apps/web/

FROM packages AS build
RUN npm ci
COPY . .
RUN npm run build -w @receiptflow/api && npm run build -w @receiptflow/ai-worker && npm run build -w @receiptflow/web

# Only what the two services need while running.
FROM packages AS runtime-packages
RUN npm ci --omit=dev -w @receiptflow/events -w @receiptflow/platform -w @receiptflow/api -w @receiptflow/ai-worker \
  && npm cache clean --force

FROM apache/kafka:4.3.1
USER root
# Each program has its own user, so the AI worker cannot read the database's files or the API's secrets.
RUN apk add --no-cache postgresql17 libstdc++ tini \
  && addgroup -S files \
  && adduser -S -G files api \
  && adduser -S -G files worker
COPY --from=node:24-alpine /usr/local/bin/node /usr/local/bin/node

WORKDIR /app
COPY --from=runtime-packages /app ./
COPY --from=build /app/packages/events/dist packages/events/dist
COPY --from=build /app/packages/platform/dist packages/platform/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/prisma/migrations apps/api/prisma/migrations
COPY --from=build /app/apps/ai-worker/dist apps/ai-worker/dist
COPY --from=build /app/apps/web/dist apps/web/dist
COPY deploy/start.mjs deploy/kafka.properties deploy/

EXPOSE 4100
# The Kafka image declares its own volumes. Everything here is kept in /data instead.
ENTRYPOINT ["/sbin/tini", "--", "node", "deploy/start.mjs"]
CMD []
