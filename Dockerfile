# syntax=docker/dockerfile:1

# ---- Build stage ----------------------------------------------------------
FROM node:22-bookworm-slim AS build
WORKDIR /app

# Copy the workspace manifests first so `npm ci` can install everything, then
# copy the sources and build. Splitting these keeps dependency installs cached.
COPY package.json package-lock.json ./
COPY packages/protocol/package.json ./packages/protocol/
COPY apps/hub/package.json ./apps/hub/
COPY apps/agent/package.json ./apps/agent/
COPY apps/web/package.json ./apps/web/
RUN npm ci --no-audit --no-fund

COPY tsconfig.base.json ./
COPY packages ./packages
COPY apps ./apps
RUN npm run build

# ---- Runtime stage --------------------------------------------------------
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps ./apps

ENV DESKPULSE_HOST=0.0.0.0 \
    DESKPULSE_PORT=8790 \
    DESKPULSE_DB=/data/deskpulse.sqlite

VOLUME ["/data"]
EXPOSE 8790

CMD ["node", "apps/hub/dist/index.js"]