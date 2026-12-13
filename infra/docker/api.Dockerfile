FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/config/package.json packages/config/package.json
RUN npm ci
COPY . .
RUN npm run build -w @starter/shared && npm run build -w @starter/api

FROM node:24-alpine
# Trình chấm bài (python-runner) gọi Python 3 qua child_process; image node không có sẵn nên phải cài.
RUN apk add --no-cache python3
ENV NODE_ENV=production
ENV PYTHON_BIN=/usr/bin/python3
WORKDIR /app
COPY --from=build /app/package*.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/package.json apps/api/package.json
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/packages/shared/package.json packages/shared/package.json
COPY --from=build /app/packages/shared/dist packages/shared/dist
USER node
EXPOSE 4000
CMD ["node", "apps/api/dist/app/server.js"]
