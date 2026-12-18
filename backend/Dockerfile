# Backend Dockerfile
FROM node:22-alpine AS base

# OpenSSL 3 so Prisma detects the correct engine target
RUN apk add --no-cache openssl

# Install dependencies only when needed
FROM base AS deps
WORKDIR /app/backend

# Copy package files
COPY backend/package*.json ./
RUN npm ci

# Generate Prisma Client
COPY backend/prisma ./prisma
RUN npx prisma generate

# Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app/backend

COPY --from=deps /app/backend/node_modules ./node_modules
COPY backend/ ./
# Catalogue seed imports the same source used by the editor.
COPY shared/ /app/shared/

# Generate Prisma Client again for build
RUN npx prisma generate

# Build TypeScript
RUN npm run build

# Production image, copy all the files and run the app
FROM base AS runner
WORKDIR /app/backend

ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nodejs

# Copy necessary files
COPY --from=builder --chown=nodejs:nodejs /app/backend/dist ./dist
COPY --from=builder --chown=nodejs:nodejs /app/backend/src/services/email/templates ./dist/services/email/templates
COPY --from=builder --chown=nodejs:nodejs /app/backend/node_modules ./node_modules
COPY --from=builder --chown=nodejs:nodejs /app/backend/package*.json ./
COPY --from=builder --chown=nodejs:nodejs /app/backend/prisma ./prisma
COPY --from=builder --chown=nodejs:nodejs /app/shared /app/shared

# Generate Prisma Client for production (node directly: npm/npx are
# removed below, their bundled dependencies carry HIGH/CRITICAL
# advisories; runtime and the migrate profile call node directly too)
RUN node node_modules/prisma/build/index.js generate \
 && apk add --no-cache --upgrade busybox \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

# Local upload root (<cwd>/.data: uploads/ + private-artwork-reviews/).
# Created here owned by the runtime user so the named volume mounted over
# it in compose inherits writable ownership on first use; the rest of the
# container filesystem stays read-only.
RUN mkdir -p /app/backend/.data/uploads && chown -R nodejs:nodejs /app/backend/.data

USER nodejs

EXPOSE 3000

ENV PORT=3000
ENV HOST=0.0.0.0

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1

# Start the server (workers run inside this process)
CMD ["node", "dist/index.js"]

