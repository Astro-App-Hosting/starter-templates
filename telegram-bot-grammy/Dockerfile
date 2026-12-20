# A Telegram bot (grammY) run as an unprivileged user. It needs no address of its own: with long polling it asks
# Telegram for messages itself. In webhook mode (WEBHOOK_URL set) it listens on PORT for Telegram's requests.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080
# package-lock.json is committed: npm ci installs exactly those versions
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
USER node
# Only used in webhook mode
EXPOSE 8080
# No HEALTHCHECK: the bot counts as running while its process runs (a polling bot answers no requests)
CMD ["node", "src/index.js"]
