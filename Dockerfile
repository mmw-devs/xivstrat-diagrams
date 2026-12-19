# 阶段一：安装依赖并构建 Web 前端
FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/playground/package.json apps/playground/
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/diagram-core/package.json packages/diagram-core/
COPY packages/diagram-editor/package.json packages/diagram-editor/
RUN npm ci

COPY . .
RUN npm run build

# 阶段二：Node 服务端同时提供 API、WebSocket 实时协作和构建好的前端
FROM node:24-alpine
WORKDIR /app

ENV NODE_ENV=production \
    PORT=8787 \
    HOST=0.0.0.0 \
    DATA_DIR=/data

COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/diagram-core/package.json ./packages/diagram-core/package.json
COPY --from=build /app/packages/diagram-core/src ./packages/diagram-core/src
COPY --from=build /app/packages/diagram-editor/package.json ./packages/diagram-editor/package.json
COPY --from=build /app/packages/diagram-editor/src ./packages/diagram-editor/src
COPY --from=build /app/apps/server/package.json ./apps/server/package.json
COPY --from=build /app/apps/server/src ./apps/server/src
COPY --from=build /app/apps/server/skill ./apps/server/skill
COPY --from=build /app/apps/web/dist ./apps/web/dist

VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8787/ || exit 1
CMD ["node", "--import", "tsx", "apps/server/src/index.ts"]
