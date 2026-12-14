FROM node:24-bookworm-slim
WORKDIR /app
COPY backend/server.mjs backend/server.mjs
CMD ["node","backend/server.mjs"]
