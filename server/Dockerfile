# Image máy chủ API. Dựng từ thư mục gốc dự án vì dùng quy tắc trong frontend/src/lib, frontend/src/data
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY server/package.json server/package-lock.json server/
RUN npm ci --prefix server --omit=dev
COPY frontend/package.json frontend/
COPY frontend/src/lib frontend/src/lib
COPY frontend/src/data frontend/src/data
COPY server server
USER node
WORKDIR /app/server
CMD ["node", "index.js"]
