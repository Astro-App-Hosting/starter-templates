# A Discord bot (discord.js) run as an unprivileged user. It connects to Discord itself, so it needs no address and no
# port of its own.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# package-lock.json is committed: npm ci installs exactly those versions
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
USER node
# No HEALTHCHECK and no port: the bot counts as running while its process runs
CMD ["node", "src/index.js"]
