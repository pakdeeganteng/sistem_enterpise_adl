FROM node:22-bookworm-slim

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY --chown=node:node . .
RUN mkdir -p /run/auth-keys && chown node:node /run/auth-keys

ENV NODE_ENV=production
ENV PORT=4000

USER node

EXPOSE 4000

CMD ["sh", "-c", "node scripts/ensure-dev-keys.js && npm run db:migrate && node src/server.js"]
