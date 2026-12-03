FROM node:22-alpine AS base
RUN apk upgrade --no-cache

FROM base AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx prisma generate
RUN npm test
RUN npm run build

FROM base AS runner
ARG APK_CACHE_BUST=1
RUN apk update && apk upgrade --no-cache
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs
# Runtime only uses node (scripts/migrate.mjs and server.js); remove bundled npm/corepack/yarn.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn*
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder /app/prisma ./prisma
COPY start.sh ./start.sh
COPY scripts ./scripts
USER nextjs
EXPOSE 3000
ENV PORT=3000
# Docker sets HOSTNAME to the container id; listen on all interfaces so the
# in-container health check can reach the server on localhost.
ENV HOSTNAME=0.0.0.0
CMD ["sh", "start.sh"]
