import type { NextConfig } from 'next';
import { validateEnv } from './src/env/schema';

// Fail `next dev` / `next build` immediately if env vars are missing or malformed.
// SKIP_ENV_VALIDATION is only for tooling that loads this file without needing env (`next typegen`).
if (process.env.SKIP_ENV_VALIDATION !== '1') {
  validateEnv(process.env);
}

// Static security headers. The nonce-based Content-Security-Policy is added in the core-patterns stage.
const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
  // The directives that can't break scripts or styles; the full nonce-based policy comes later.
  {
    key: 'Content-Security-Policy',
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  },
];

// Photos come from the public Supabase Storage buckets, as <bucket>/<whose>/<name>.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL)
  : undefined;
const PHOTO = '/storage/v1/object/public/[a-z-]+/[0-9a-f-]+/[0-9a-f-]+\\.(jpg|png|webp)';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  images: {
    // A month. The default, four hours, had the same copies made again all day, and Vercel counts each.
    // An address never gets another picture: every upload has a name of its own, and Vercel tells the
    // app's own pictures apart by their content. Deleting one clears its copies (deleteFiles).
    minimumCacheTTL: 31 * 24 * 60 * 60,
    // Only the local Supabase stack is on a private IP; hosted projects are public hosts.
    dangerouslyAllowLocalIP: ['127.0.0.1', 'localhost'].includes(supabaseUrl?.hostname ?? ''),
    // Only what Carza shows (and by its plain address only: see rewrites).
    localPatterns: ['brand', 'catalog', 'icons'].map((folder) => ({
      pathname: `/${folder}/**`,
      search: '',
    })),
    remotePatterns: supabaseUrl
      ? [
          {
            protocol: supabaseUrl.protocol === 'https:' ? 'https' : 'http',
            hostname: supabaseUrl.hostname,
            port: supabaseUrl.port,
            pathname: PHOTO,
            search: '',
          },
        ]
      : [],
  },
  rewrites: async () => ({
    // Copies are made of a picture's plain address, letter for letter: that is the one they are cleared by.
    beforeFiles: [
      {
        source: '/_next/image',
        missing: [
          {
            type: 'query',
            key: 'url',
            value: `^(${supabaseUrl?.origin.replaceAll('.', '\\.')}${PHOTO}|/[\\w./-]+)$`,
          },
        ],
        destination: '/404',
      },
    ],
  }),
  headers: async () => [
    { source: '/:path*', headers: securityHeaders },
    // Browsers must always pick up a new service worker straight away.
    {
      source: '/sw.js',
      headers: [
        { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
      ],
    },
  ],
  poweredByHeader: false,
  typedRoutes: true,
  // Internal packages ship TypeScript source; Next compiles them.
  transpilePackages: ['@carza/shared', '@carza/db'],
};

export default nextConfig;
