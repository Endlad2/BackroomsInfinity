FROM node:24-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
FROM node:24-alpine
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json ./
COPY game/core/ ./game/core/
COPY game/network/protocol.js ./game/network/protocol.js
COPY server/world/ ./server/world/
COPY content/levels/world-index.json ./content/levels/world-index.json
RUN mkdir -p /data && chown node:node /data
USER node
ENV WORLD_HOST=0.0.0.0 WORLD_PORT=8787 WORLD_STATE=/data/world.json
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD ["node","-e","fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","server/world/index.js"]
