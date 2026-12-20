# Build the React front end, then run the Node API that serves it, as an unprivileged user.
FROM node:22-alpine AS build
WORKDIR /app
# package-lock.json is committed: npm ci installs exactly those versions
COPY package.json package-lock.json ./
RUN npm ci
# Values that start with VITE_ are read at build time
ARG VITE_API_URL=""
ENV VITE_API_URL=${VITE_API_URL}
COPY . .
RUN npm run build

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-3000}/api/health" || exit 1
CMD ["node", "server/index.js"]
