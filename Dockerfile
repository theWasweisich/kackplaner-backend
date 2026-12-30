FROM node:26.15.1-slim AS prod-deps
WORKDIR /app

COPY package-lock.json package.json ./
RUN npm ci --omit=dev

FROM node:26.15.1-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=8080

COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src

USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/server.ts"]