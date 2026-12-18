const { validatePublicOrigin } = require('./lib/url-config');
// Development-only defaults; never used by a production build.
const DEV_API_ORIGIN = 'http://localhost:3000';
const DEV_APP_ORIGIN = 'http://localhost:3001';
// Next.js phase names (next/constants values), inlined to avoid a
// hard dependency when tooling loads this file without Next installed.
const PHASE_PRODUCTION_BUILD = 'phase-production-build';
const PHASE_DEVELOPMENT_SERVER = 'phase-development-server';

// NEXT_PUBLIC_* values are inlined at build time. A production build
// must carry valid https public origins; localhost/private/http values
// fail the build instead of silently shipping to browsers. Development
// keeps explicit localhost defaults. At production-server runtime the
// build-time variables are normally absent (Docker runner), so absent
// values are left unset there instead of failing startup or inventing
// a localhost value. Values are never printed.
function resolvePublicOrigins(phase) {
  // `next lint` loads the config with the production-build phase but
  // produces no bundle; it must not require production URL values.
  const isLint = process.argv.includes('lint');
  const isProductionBuild = phase === PHASE_PRODUCTION_BUILD && !isLint;
  const resolve = (value, varName, devDefault) => {
    if (value) {
      return validatePublicOrigin(value, varName, {
        production: isProductionBuild,
        required: isProductionBuild,
      });
    }
    if (isProductionBuild) {
      return validatePublicOrigin(undefined, varName, { production: true });
    }
    return phase === PHASE_DEVELOPMENT_SERVER || isLint ? devDefault : undefined;
  };
  return {
    NEXT_PUBLIC_API_URL: resolve(
      process.env.NEXT_PUBLIC_API_URL,
      'NEXT_PUBLIC_API_URL',
      DEV_API_ORIGIN,
    ),
    NEXT_PUBLIC_APP_URL: resolve(
      process.env.NEXT_PUBLIC_APP_URL,
      'NEXT_PUBLIC_APP_URL',
      DEV_APP_ORIGIN,
    ),
  };
}

/** @type {import('next').NextConfig} */
function createNextConfig(phase) {
  const publicOrigins = resolvePublicOrigins(phase);
  const env = Object.fromEntries(
    Object.entries(publicOrigins).filter(([, value]) => value !== undefined),
  );
  return {
  output: 'standalone',
  devIndicators: process.env.NEXT_PUBLIC_CONSOLIDATION_RECEIPTS_ENABLED === 'true' ? false : undefined,
  // tsc and eslint run as separate verified steps; running them inside the
  // build doubles its memory peak and gets the worker OOM-killed on small boxes.
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
  outputFileTracingRoot: __dirname,
  reactStrictMode: true,
  images: {
    localPatterns: [
      {
        pathname: '/placeholder.svg**',
        search: '',
      },
    ],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
    ],
  },
  serverExternalPackages: ['canvas'],
  env,
  webpack: (config, { isServer }) => {
    // Ignore canvas on the server side (Fabric.js requirement)
    if (isServer) {
      config.externals = config.externals || []
      config.externals.push('canvas')
    }

    // Fix for Fabric.js
    config.resolve.fallback = {
      ...config.resolve.fallback,
      canvas: false,
    }

    return config
  },
  async redirects() {
    return [
      {
        source: '/designs',
        destination: '/editor',
        permanent: false,
      },
    ]
  },
  async rewrites() {
    return {
      // T222m: the loyalty surface is hidden (reviewer
      // decision, 2026-12-04). /retired/loyalty has no route,
      // so /loyalty resolves to the site's existing 404
      // behaviour (not-found page, real 404 status) while the
      // browser URL stays /loyalty - a rewrite, not a
      // redirect. The page file itself also stays in the
      // tree, gated by its own notFound() call. Do not create
      // a route at the destination or the surface returns.
      //
      // beforeFiles is load-bearing: a plain-array rewrite
      // lands in afterFiles, which is only consulted when no
      // filesystem route matches - and /loyalty has one, so
      // the measured first attempt never fired (the route
      // answered 200 with the not-found body). beforeFiles
      // rewrites run before the filesystem is checked.
      beforeFiles: [
        {
          source: '/loyalty',
          destination: '/retired/loyalty',
        },
      ],
      afterFiles: [],
      fallback: [],
    }
  },
  };
}

module.exports = createNextConfig;
