FROM node:22-bookworm-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/rendezvous/package.json apps/rendezvous/package.json
COPY packages/protocol/package.json packages/protocol/package.json

RUN npm ci

COPY tsconfig.base.json ./
COPY apps/rendezvous apps/rendezvous
COPY packages/protocol packages/protocol

RUN npm run build --workspace @yourvoice/protocol \
 && npm run build --workspace @yourvoice/rendezvous


FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production
ENV HOST=::
ENV PORT=8080

WORKDIR /app

RUN useradd \
  --system \
  --uid 10001 \
  --create-home \
  yourvoice

COPY --from=build \
  /app/apps/rendezvous/dist \
  /app/apps/rendezvous/dist

COPY --from=build \
  /app/packages/protocol/dist \
  /app/packages/protocol/dist

COPY apps/rendezvous/package.json \
  /app/apps/rendezvous/package.json

COPY packages/protocol/package.json \
  /app/packages/protocol/package.json

COPY package.json package-lock.json /app/

RUN npm ci \
  --omit=dev \
  --ignore-scripts \
  && npm cache clean --force

USER 10001

EXPOSE 8080

CMD ["node", "apps/rendezvous/dist/index.js"]
