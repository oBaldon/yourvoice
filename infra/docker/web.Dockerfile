FROM node:22-bookworm-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/connectivity/package.json packages/connectivity/package.json
COPY packages/protocol/package.json packages/protocol/package.json

RUN npm ci

COPY tsconfig.base.json ./
COPY apps/web apps/web
COPY packages/connectivity packages/connectivity
COPY packages/protocol packages/protocol

RUN npm run build --workspace @yourvoice/web


FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production
ENV WEB_HOST=::
ENV WEB_PORT=5173

WORKDIR /app

RUN useradd --system --uid 10001 --create-home yourvoice

COPY --from=build /app/apps/web/dist /app/apps/web/dist
COPY apps/web/scripts/serve.mjs /app/apps/web/scripts/serve.mjs
COPY apps/web/scripts/runtime-config.mjs /app/apps/web/scripts/runtime-config.mjs

USER 10001

EXPOSE 5173

CMD ["node", "apps/web/scripts/serve.mjs"]
