FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM build AS production-dependencies
RUN npm prune --omit=dev --ignore-scripts

FROM postgres:16-alpine AS postgres-runtime
RUN apk upgrade --no-cache && apk add --no-cache su-exec && ln -sf /sbin/su-exec /usr/local/bin/gosu

FROM redis:7.4-alpine AS redis-runtime
RUN apk upgrade --no-cache

FROM caddy:2-alpine AS proxy-runtime
RUN apk upgrade --no-cache && apk del --no-cache curl

FROM gcr.io/distroless/cc-debian13:nonroot AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=production-dependencies --chown=nonroot:nonroot /app/node_modules ./node_modules
COPY --from=build --chown=nonroot:nonroot /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build --chown=nonroot:nonroot /app/dist ./dist
COPY --chown=nonroot:nonroot package.json package-lock.json ./
USER nonroot
EXPOSE 3000
CMD ["node", "dist/main.js"]
