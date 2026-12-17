# ==============================================================================
# Stage 1: Svelte 5 + Vite 6 Static SPA Builder (Monorepo Root Context)
# ==============================================================================
FROM node:22-alpine AS builder

RUN corepack enable

WORKDIR /workspace
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json ./apps/web/package.json

RUN pnpm install --frozen-lockfile

COPY apps/web ./apps/web

ARG BASE_PATH=""
ARG PUBLIC_API_BASE_URL=""
ENV DURO_ADAPTER=static \
    BASE_PATH=${BASE_PATH} \
    PUBLIC_API_BASE_URL=${PUBLIC_API_BASE_URL}

RUN pnpm --filter @duro/web run build

# ==============================================================================
# Stage 2: Lightweight Production Nginx Runtime (Non-Root UID 101, Port 8080)
# ==============================================================================
FROM nginxinc/nginx-unprivileged:1.27-alpine

COPY --chown=101:101 apps/web/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=builder --chown=101:101 /workspace/apps/web/build /usr/share/nginx/html

ENV NGINX_ENVSUBST_FILTER="API_UPSTREAM" \
    API_UPSTREAM="http://api:8080"

EXPOSE 8080
USER 101

CMD ["nginx", "-g", "daemon off;"]
