FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
# Optional audience measure (src/web/analytics.ts): empty = none.
ARG VITE_UMAMI_SRC=""
ARG VITE_UMAMI_ID=""
RUN pnpm build:web

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/web /usr/share/nginx/html
