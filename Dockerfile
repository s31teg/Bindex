# syntax=docker/dockerfile:1

# Bindex image: Next.js standalone output plus the bundled migration runner.
# The same image runs the `app` and the one-shot `migrate` service.

FROM node:26-slim AS base
WORKDIR /app

# ---- dependencies ----------------------------------------------------------
FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# ---- build -----------------------------------------------------------------
FROM base AS builder
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# `next build` must not need a database, so no DATABASE_URL is set here.
RUN npm run build && npm run build:scripts

# ---- runtime ---------------------------------------------------------------
FROM base AS runner
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

# /data/media must exist and be owned by `node` before it becomes a volume, so
# a fresh named volume inherits that ownership. `.next` must be writable for
# the prerender cache.
RUN mkdir -p /data/media .next \
    && chown -R node:node /data /app

COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/drizzle ./drizzle
COPY --from=builder --chown=node:node /app/dist ./dist

USER node
VOLUME ["/data/media"]
EXPOSE 3000

# node:slim has no curl, so probe with node itself.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

CMD ["node", "server.js"]
