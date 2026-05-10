# ── Stage 1: Install deps ─────────────────────────────────────────────────────
FROM node:20-alpine AS deps
WORKDIR /app

# Only copy package files first (better layer caching)
COPY package.json package-lock.json ./
RUN npm ci --frozen-lockfile

# ── Stage 2: Build the Next.js app ────────────────────────────────────────────
FROM node:20-alpine AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Build the production bundle
RUN npm run build

# ── Stage 3: Production runner (minimal image) ────────────────────────────────
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
# Optionally set the port Next.js listens on (default 3000)
ENV PORT=3000

# Create a non-root user for security
RUN addgroup --system --gid 1001 nodejs && \
    adduser  --system --uid 1001 nextjs

# Copy only the required output from the builder with correct permissions
COPY --from=builder --chown=nextjs:nodejs /app/.next-prod   ./.next-prod
COPY --from=builder --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/package.json ./package.json
COPY --from=builder --chown=nextjs:nodejs /app/next.config.mjs ./next.config.mjs
COPY --from=builder --chown=nextjs:nodejs /app/scripts      ./scripts

# The config/ folder holds settings.json (persisted API keys etc.)
# We skip baking it into the image – mount it at runtime instead.
# But create the directory so the app doesn't crash if no volume is mounted.
RUN mkdir -p config && chown -R nextjs:nodejs config

USER nextjs

EXPOSE 3000

CMD ["npm", "run", "start"]
