# Build from the repository root so npm workspaces use the committed lockfile.
FROM node:24.24.0-bookworm AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json ./client/package.json
COPY server/package.json ./server/package.json
RUN npm ci
COPY client ./client
COPY server ./server
RUN npm run build --workspace=client && npm run build --workspace=server

FROM nginx:1.30.9-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/client/dist /usr/share/nginx/html
EXPOSE 80

FROM node:24.24.0-bookworm-slim AS api
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json ./client/package.json
COPY server/package.json ./server/package.json
RUN npm ci --omit=dev --workspace=server --include-workspace-root=false
COPY --from=build /app/server/dist ./server/dist
COPY docker/api-entrypoint.mjs ./docker/api-entrypoint.mjs
USER node
EXPOSE 3000
CMD ["node", "docker/api-entrypoint.mjs"]
