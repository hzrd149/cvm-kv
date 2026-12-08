FROM oven/bun:1.4.5-debian
WORKDIR /app

COPY package.json bun.lock ./
COPY client/package.json client/
COPY napplet/package.json napplet/
COPY spec/package.json spec/
COPY server/package.json server/
RUN bun install --frozen-lockfile --production --filter @cvm-kv/server \
    && mkdir -m 0700 /data && chown bun:bun /data

COPY spec/protocol.ts spec/
COPY spec/v1/tool-hashes.json spec/v1/
COPY server/index.ts server/
COPY server/src/ server/src/
COPY deno.json ./
RUN chmod 644 *.json client/package.json server/package.json server/index.ts server/src/*.ts \
    spec/package.json spec/protocol.ts spec/v1/tool-hashes.json

ENV NODE_ENV=production DATA_DIR=/data
USER bun
VOLUME ["/data"]
CMD ["bun", "server/index.ts"]
