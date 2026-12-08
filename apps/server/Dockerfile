FROM node:26.13.1-alpine AS build

WORKDIR /app

# Copy root workspace files
COPY package.json package-lock.json ./

# Copy scripts
COPY ../../scripts scripts

# Copy all package.json files first
COPY ../../packages/core/package.json packages/core/package.json
COPY ../../packages/crdt/package.json packages/crdt/package.json
COPY ../../apps/server/package.json apps/server/package.json

# Install dependencies for server workspaces only (avoids desktop/scripts native deps)
RUN npm ci --include-workspace-root -w @colanode/core -w @colanode/crdt -w @colanode/server

# Copy source files
COPY ../../packages/core packages/core
COPY ../../packages/crdt packages/crdt
COPY ../../apps/server apps/server
COPY ../../tsconfig.base.json ./

# Build packages
RUN npm run build -w @colanode/core && \
    npm run build -w @colanode/crdt && \
    npm run build -w @colanode/server

FROM node:26.13.1-alpine

WORKDIR /app

COPY package.json package-lock.json ./
COPY ../../packages/core/package.json packages/core/package.json
COPY ../../packages/crdt/package.json packages/crdt/package.json
COPY ../../apps/server/package.json apps/server/package.json

RUN npm ci --omit=dev --ignore-scripts --include-workspace-root -w @colanode/core -w @colanode/crdt -w @colanode/server

COPY --from=build /app/apps/server/dist apps/server/dist

ENV NODE_ENV=production

EXPOSE 3000

CMD ["node", "apps/server/dist/index.js"]
