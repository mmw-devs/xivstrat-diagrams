# 阶段一：安装依赖并构建播放器
FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/playground/package.json apps/playground/
COPY packages/diagram-core/package.json packages/diagram-core/
RUN npm ci

COPY . .
RUN npm run build

# 阶段二：用 Nginx 提供静态文件
FROM nginx:stable-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/playground/dist /usr/share/nginx/html
EXPOSE 80
