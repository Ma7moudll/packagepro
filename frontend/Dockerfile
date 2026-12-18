# Frontend Dockerfile
FROM node:22-alpine AS base

# Install dependencies only when needed
FROM base AS deps
WORKDIR /app/frontend

COPY frontend/package*.json ./
RUN npm ci

# Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app/frontend

COPY --from=deps /app/frontend/node_modules ./node_modules
COPY frontend/ ./
# The unified catalogue is shared source outside the frontend directory.
COPY shared/ /app/shared/
# Pure F42 review validator imported by the browser export module.
COPY backend/src/modules/designs/artwork-review-contract.ts /app/backend/src/modules/designs/artwork-review-contract.ts
# Pure scoped thank-you-card preview contract, no database/service imports.
COPY backend/src/modules/catalog/thank-you-preview.ts /app/backend/src/modules/catalog/thank-you-preview.ts

# Pure loyalty-card preview contract, no database/service imports.
COPY backend/src/modules/catalog/loyalty-preview.ts /app/backend/src/modules/catalog/loyalty-preview.ts

# Pure stand-up-pouch artwork surface safety contract.
COPY backend/src/modules/catalog/pouch-preview-contract.ts /app/backend/src/modules/catalog/pouch-preview-contract.ts

# Pure frosted ziplock artwork surface safety contract.
COPY backend/src/modules/catalog/ziplock-preview.ts /app/backend/src/modules/catalog/ziplock-preview.ts

# Pure menu-card preview and unsupported-artwork contract.
COPY backend/src/modules/catalog/menu-preview.ts /app/backend/src/modules/catalog/menu-preview.ts

# Set build-time environment variables. NEXT_PUBLIC_API_URL is required
# and has no localhost fallback: a production bundle must never point the
# customer's browser at localhost. Fail the build loudly if it is missing.
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_APP_URL
RUN test -n "$NEXT_PUBLIC_API_URL" || { echo "ERROR: NEXT_PUBLIC_API_URL build-arg is required" >&2; exit 1; }
RUN test -n "$NEXT_PUBLIC_APP_URL" || { echo "ERROR: NEXT_PUBLIC_APP_URL build-arg is required" >&2; exit 1; }
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}
# Optional public keys (site key / DSN are public by design). Empty keeps
# CAPTCHA/Sentry unavailable; no backend secret ever enters this image.
ARG NEXT_PUBLIC_RECAPTCHA_SITE_KEY
ARG NEXT_PUBLIC_SENTRY_DSN
ENV NEXT_PUBLIC_RECAPTCHA_SITE_KEY=${NEXT_PUBLIC_RECAPTCHA_SITE_KEY}
ENV NEXT_PUBLIC_SENTRY_DSN=${NEXT_PUBLIC_SENTRY_DSN}
# Shape check, not just presence: production values must be https public
# origins (no localhost/private/http, no path). The validator names the
# variable and reason only; values are never printed.
RUN node -e "const {validatePublicOrigin}=require('./lib/url-config'); validatePublicOrigin(process.env.NEXT_PUBLIC_API_URL,'NEXT_PUBLIC_API_URL',{production:true,required:true}); validatePublicOrigin(process.env.NEXT_PUBLIC_APP_URL,'NEXT_PUBLIC_APP_URL',{production:true,required:true});"

# Build Next.js
RUN npm run build

# Production image, copy all the files and run next
FROM base AS runner
WORKDIR /app/frontend

# Runtime needs only node: drop npm (its bundled dependencies carry
# HIGH/CRITICAL advisories Trivy reports) and patch busybox.
RUN apk add --no-cache --upgrade busybox \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Copy necessary files
# chown like the other runner copies: public assets must be readable by
# the runtime user regardless of build-context directory permissions
# (a 0770 context dir otherwise crashes Next at startup with EACCES).
COPY --from=builder --chown=nextjs:nodejs /app/frontend/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/frontend/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/frontend/.next/static ./.next/static

USER nextjs

EXPOSE 3001

ENV PORT=3001
ENV HOSTNAME="0.0.0.0"

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/ || exit 1

CMD ["node", "server.js"]

