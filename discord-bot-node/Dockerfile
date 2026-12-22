# A Discord bot (discord.js) run as an unprivileged user. By default it connects to Discord itself, so it needs no
# address and no port of its own; with WEBHOOK_URL set it answers its interactions endpoint on PORT (8080).
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# package-lock.json is committed: npm ci installs exactly those versions
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
USER node
# Used only by the interactions endpoint (WEBHOOK_URL set); the gateway mode listens on nothing
EXPOSE 8080
# No HEALTHCHECK: the bot counts as running while its process runs
CMD ["node", "src/index.js"]
