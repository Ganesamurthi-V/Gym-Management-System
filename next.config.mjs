import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import withSerwistInit from '@serwist/next'
import { withSentryConfig } from '@sentry/nextjs'

/**
 * ── WHY THIS FILE IS NOW ESM ─────────────────────────────────────────────────
 * `@serwist/next` ships ESM only (`"type": "module"`, `.mjs` entry points), so
 * it cannot be `require()`d from a CommonJS `next.config.js`. The config was
 * converted to `.mjs` during the unified-app migration; everything else in it is
 * carried over unchanged.
 */

const isDev = process.env.NODE_ENV !== 'production'
const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim()
const posthogAssetHost = posthogHost?.replace('.i.posthog.com', '-assets.i.posthog.com')

const securityHeaders = [
  // Pages and static assets are same-origin only. Explicit so no proxy default of
  // `Access-Control-Allow-Origin: *` is inherited; API routes set CORS themselves.
  { key: 'Cross-Origin-Resource-Policy', value: 'same-site' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      // Hardening carried over from the member app's stricter policy. None of
      // these are new restrictions on anything the app actually does.
      "base-uri 'self'",
      // api.razorpay.com: when Checkout cannot open its popup (bank and card 3-D Secure pages on some
      // phone browsers) it falls back to posting a form from this page to Razorpay; 'self' alone would
      // block that payment step. Exact host only.
      "form-action 'self' https://api.razorpay.com",
      "object-src 'none'",
      // 'unsafe-eval' is only needed by React's dev-mode stack reconstruction;
      // production bundles never eval, so it is dev-only. 'unsafe-inline' stays
      // for Next's inline bootstrap + the theme script (a nonce would force every
      // page dynamic and defeat the static-asset caching this app relies on).
      `script-src 'self' 'unsafe-inline' ${isDev ? "'unsafe-eval' " : ''}https://maps.googleapis.com https://fonts.googleapis.com https://static.cloudflareinsights.com https://checkout.razorpay.com${posthogAssetHost ? ` ${posthogAssetHost}` : ''}`, 
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      // `blob:` is required by the member membership-card QR renderer. Remote
      // images are limited to the hosts the app actually loads (Supabase storage,
      // Google Maps tiles) instead of any https origin.
      "img-src 'self' blob: data: https://*.supabase.co https://maps.googleapis.com https://maps.gstatic.com https://*.googleusercontent.com https://cdn.razorpay.com",
      // PostHog: the API host takes events and replay uploads; the asset host serves the remote config
      // (/array/<token>/config) that tells the SDK replay is on. Without it the SDK never starts recording.
      `connect-src 'self' https://api.groq.com https://content-crawdad-120459.upstash.io https://maps.googleapis.com https://maps.gstatic.com https://*.sentry.io https://cloudflareinsights.com https://api.razorpay.com https://lumberjack.razorpay.com${posthogHost ? ` ${posthogHost}` : ''}${posthogAssetHost && posthogAssetHost !== posthogHost ? ` ${posthogAssetHost}` : ''}`, 
      "font-src 'self' data: https://fonts.gstatic.com",
      // Razorpay Checkout opens its payment form in an iframe from these hosts
      // (member renew / pay-due pages). Nothing else on the app frames content.
      "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com",
      "frame-ancestors 'none'",
      "worker-src 'self' blob:",
      // Required so the browser is allowed to fetch manifest-owner.json /
      // manifest-member.json for PWA installation.
      "manifest-src 'self'",
    ].join('; '),
  },
]

/**
 * Service worker for the unified PWA.
 *
 * ONE service worker serves both experiences because they share an origin. It
 * only ever caches same-origin static assets (script/style/font/image) and the
 * offline shell — never navigations, never Supabase responses. See app/sw.ts.
 */
const withSerwist = withSerwistInit({
  swSrc: 'app/sw.ts',
  swDest: 'public/sw.js',
  disable: process.env.NODE_ENV === 'development',
  // The default reloads the page on every reconnect, which on patchy 4G wiped half-filled forms and
  // open dialogs. Pages resync themselves (useRealtimeChannel, useOptimistic).
  reloadOnOnline: false,
  // Precache the offline page and its logo only. The default took every build file: 305 files, 2.42 MB
  // compressed, on the first visit (exceljs, jspdf, recharts, three, member pages). Build files are cached
  // on first use (app/sw.ts) and served immutable. `exclude` does not apply to the entries listed here.
  // The revision is the file's own hash: a changed page or logo reaches returning visitors on any host.
  exclude: [() => true],
  additionalPrecacheEntries: ['/offline.html', '/favicon-192.png'].map((url) => ({
    url,
    revision: createHash('md5').update(readFileSync(new URL(`./public${url}`, import.meta.url))).digest('hex'),
  })),
})

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // On a push to main the workflow's `check` job has already run `tsc --noEmit`, so the deploy build skips
  // the repeat. Local and manual-dispatch builds leave this unset and still type check.
  typescript: { ignoreBuildErrors: process.env.SKIP_BUILD_TYPECHECK === 'true' },
  async redirects() {
    // Installed apps keep the home-screen shortcut to the removed card page.
    return [{ source: '/m/membership/card', destination: '/m/membership', permanent: true }]
  },
  // Inlined into the server code when set at build time, because it does not fit in Lambda's 4 KB of environment
  // variables (BUILD_ONLY in infra/sst.config.ts). Only server-only code reads it, so it stays out of the browser.
  env: process.env.RECORDING_EXCLUDED_GYM_IDS
    ? { RECORDING_EXCLUDED_GYM_IDS: process.env.RECORDING_EXCLUDED_GYM_IDS }
    : {},
  async headers() {
    return [
      { source: '/(.*)', headers: securityHeaders },
      /*
        Mark the app-host root as noindex.

        app.thegymflow.in/ only ever 307-redirects (to /auth/login or the role home),
        and robots.ts allows `/` to be crawled, so Googlebot fetches it, follows the
        redirect, and reports it in Search Console as "Page with redirect". A <meta
        robots> tag cannot fix this because the page never renders — it redirects
        first — so the signal has to be an HTTP header, which is sent on the redirect
        response itself.

        Scoped to the exact path `/` only. The security headers above still apply to
        every route; this adds one extra header to the root and nothing else, so no
        real content page is affected.
      */
      // Auth pages can carry state in the URL; keep them out of shared caches.
      {
        source: '/auth/:path*',
        headers: [{ key: 'Cache-Control', value: 'no-store, max-age=0' }],
      },
      {
        source: '/',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, follow' }],
      },
    ]
  },
  experimental: {
    // Issue 4 fix: Set staleTimes to enable client-side router cache for
    // dynamic routes. Next.js 15 defaults to 0s for dynamic routes, meaning
    // every single navigation (even back to a page just visited) triggers a
    // full RSC round-trip. 30s is conservative: all mutation paths in this app
    // already call router.refresh(), so stale
    // RSC payloads will not be served after data-mutating user actions.
    staleTimes: {
      // Raised from 30s. These pages are per-owner and read the auth cookie, so
      // they can never live in the shared server-side Full Route Cache — the
      // browser-scoped Router Cache is the only safe place to cache them.
      // Re-opening an already-visited tab within this window renders instantly
      // with ZERO server round trip. Mutations already call
      // router.refresh(), so writes still show up.
      dynamic: 180,  // cache dynamic route RSC payloads 3min client-side
      static: 300,   // cache static route RSC payloads 5min client-side
    },
    serverActions: {
      bodySizeLimit: '2mb',
      allowedOrigins: [
        'localhost:3000',
        'localhost:3004',
        process.env.NEXT_PUBLIC_APP_URL,
      ].filter(Boolean),
    },
    // Tree-shake lucide-react and date-fns — only import used icons/functions
    optimizePackageImports: ['lucide-react', 'date-fns'],
  },

  // Keep large server-only packages out of the webpack analysis entirely
  serverExternalPackages: ['exceljs', '@supabase/ssr'],

  compiler: {
    // Remove console.log in production builds
    removeConsole: process.env.NODE_ENV === 'production' ? { exclude: ['error', 'warn'] } : false,
  },

  // Aggressive chunk splitting for better caching
  webpack(config, { isServer }) {
    if (!isServer) {
      // The full posthog-js also carries surveys, feature flags, product tours, experiments and more, none of
      // which this app uses. The parts it does use are listed in instrumentation-client.ts. An alias, so every
      // import gets this one copy: two copies would mean events sent through one that was never started.
      config.resolve.alias['posthog-js$'] = 'posthog-js/dist/module.slim.js'
      config.optimization.splitChunks = {
        ...config.optimization.splitChunks,
        cacheGroups: {
          ...config.optimization.splitChunks?.cacheGroups,
          // date-fns into its own chunk
          dateFns: {
            test: /[\\/]node_modules[\\/]date-fns[\\/]/,
            name: 'date-fns',
            chunks: 'all',
            priority: 15,
          },
        },
      }
    }
    return config
  },
}

// Serwist is applied first (inner) so Sentry's webpack wrapper composes over it.
export default withSentryConfig(withSerwist(nextConfig), {
  // For all available options, see:
  // https://www.npmjs.com/package/@sentry/webpack-plugin#options

  org: 'gym-flow',
  project: 'gymflow-production',

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,

  // Upload a larger set of source maps for prettier stack traces (increases build time)
  widenClientFileUpload: true,

  // Without a token nothing is uploaded, so generating source maps only slows the build down.
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },

  webpack: {
    // Enables automatic instrumentation of Vercel Cron Monitors. (Does not yet
    // work with App Router route handlers.)
    automaticVercelMonitors: true,

    // Tree-shaking options for reducing bundle size
    treeshake: {
      // Automatically tree-shake Sentry logger statements to reduce bundle size
      removeDebugLogging: true,
    },
  },
})
