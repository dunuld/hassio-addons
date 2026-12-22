# Home-Assistant-Addon "Aktienradar"
# Der Release-Workflow (.github/workflows/release.yml) baut das Image je Architektur (amd64,
# aarch64) und veröffentlicht es in GitHub Packages; der Supervisor lädt es über `image` in
# config.yaml, statt es auf dem Gerät zu bauen. Basis ist bewusst node:24-alpine statt eines
# Home-Assistant-Basisimages – BUILD_FROM wird deshalb nicht verwendet (und es gibt keine build.yaml).

# ---- Build: Angular-Frontend + TypeScript-Server ----
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build:all

# ---- Runtime ----
FROM node:24-alpine
ENV NODE_ENV=production \
    ADDON_MODE=1 \
    DATA_DIR=/data \
    PORT=8099
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
    && npm cache clean --force
COPY --from=build /app/dist ./dist

EXPOSE 8099
CMD ["node", "dist/server/server/src/main.js"]

LABEL io.hass.name="Aktienradar" \
      io.hass.description="Überwacht eine Watchlist von Aktien und ETFs und meldet technische Kaufsignale" \
      io.hass.type="addon" \
      io.hass.arch="amd64|aarch64"
