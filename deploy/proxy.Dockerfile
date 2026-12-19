# Build the PWA, then serve it from Caddy with the API behind the same origin.
# Build context: ./frontend. The Caddyfile comes from the "deploy" additional context.
FROM node:22-alpine AS build
WORKDIR /app/frontend
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ENV VITE_API_BASE_URL=/api/v1
RUN npm run build

FROM caddy:2-alpine
COPY --from=deploy Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/frontend/dist /srv/medusa
