/** @type {import('next').NextConfig} */
const nextConfig = {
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
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000',
  },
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

module.exports = nextConfig;
