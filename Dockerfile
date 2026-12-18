FROM node:20-slim
WORKDIR /app
COPY server/package.json ./server/package.json
RUN cd server && npm install --omit=dev
COPY server ./server
COPY web ./web
ENV NODE_ENV=production
CMD ["node", "server/server.js"]
