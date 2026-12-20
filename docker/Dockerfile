# syntax=docker/dockerfile:1
#
# Builds the game and serves it with nginx on port 8080. The build context is the project folder:
#   docker compose -f docker/compose.yaml up --build
#   (or: docker build -f docker/Dockerfile -t metro-game . && docker run -p 8080:8080 metro-game)
# What's left out of the context is in Dockerfile.dockerignore, next to this file.
#
# Base images are pinned by digest so every build uses exactly the image that was tested.
# To update: docker pull <image:tag>, then copy the new digest from `docker image inspect`.

ARG NODE_IMAGE=node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.30.6-alpine@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03

# ---------- build: install, check, then build. Any failing check stops the image. ----------
FROM ${NODE_IMAGE} AS build
WORKDIR /app
RUN chown node:node /app
USER node
# Dependencies first, so this layer stays cached until package-lock.json changes.
COPY --chown=node:node package.json package-lock.json ./
RUN --mount=type=cache,target=/home/node/.npm,uid=1000,gid=1000 \
    npm ci --no-audit --no-fund --no-update-notifier
COPY --chown=node:node . .
RUN npm run check && npm run build

# ---------- serve: static files only, served by unprivileged nginx ----------
FROM ${NGINX_IMAGE} AS production
COPY docker/nginx/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/nginx/security-headers.inc /etc/nginx/conf.d/security-headers.inc
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
