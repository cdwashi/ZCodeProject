# ── TRS production Dockerfile ──────────────────────────────────────────────
# Multi-stage: Node builds the Vite SPA, nginx:alpine serves the static files.
# One image deploys at the domain root OR any subfolder via BASE_PATH.
# Exposes port 8080 (Coolify maps this to your public URL).
# ───────────────────────────────────────────────────────────────────────────

# ── Stage 1: build ─────────────────────────────────────────────────────────
FROM node:22-alpine AS build

WORKDIR /app

# Install deps first (cached unless package files change). `npm ci` requires a
# package-lock.json in sync and gives reproducible installs.
COPY package.json package-lock.json ./
RUN npm ci

# Copy the rest of the source and build.
# .dockerignore excludes node_modules, dist, tests, scripts, .git.
COPY . .
RUN npm run build

# ── Stage 2: serve ─────────────────────────────────────────────────────────
FROM nginx:1.27-alpine

# Coolify expects the app to listen on this port. nginx listens on 8080 below.
ENV BASE_PATH=/
EXPOSE 8080

# Replace the default site config, copy the built SPA, add the entrypoint.
RUN rm /etc/nginx/conf.d/default.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Point nginx at port 8080 (Coolify convention) instead of the default 80.
RUN sed -i 's/listen 80;/listen 8080;/' /etc/nginx/conf.d/default.conf \
 && sed -i 's/listen \[::\]:80;/listen [::]:8080;/' /etc/nginx/conf.d/default.conf

COPY --from=build /app/dist /usr/share/nginx/html
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

# Lightweight healthcheck: confirm nginx responds on 8080.
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8080/ >/dev/null 2>&1 || exit 1

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
