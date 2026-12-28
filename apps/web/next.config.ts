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

// Photos come from the public Supabase Storage buckets.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL)
  : undefined;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  images: {
    // A month. The default, four hours, had the same copies made again all day, and Vercel counts each.
    // An address never gets another picture: every upload has a name of its own, and Vercel tells the
    // app's own pictures apart by their content. Deleting one clears its copies (deleteFiles).
    minimumCacheTTL: 31 * 24 * 60 * 60,
    // Only the local Supabase stack is on a private IP; hosted projects are public hosts.
    dangerouslyAllowLocalIP: ['127.0.0.1', 'localhost'].includes(supabaseUrl?.hostname ?? ''),
    // Only what Carza shows, by the exact address it shows it from: that is the one that copies are
    // cleared by.
    localPatterns: [
      ...['brand', 'catalog', 'icons'].map((folder) => ({ pathname: `/${folder}/**`, search: '' })),
      // Temporary, on the test branch: the same pictures under the app's own address, two ways.
      ...['photos-by-rewrite', 'photos-by-route'].map((folder) => ({
        pathname: `/${folder}/+([a-z-])/+([0-9a-f-])/+([0-9a-f-]).@(jpg|png|webp)`,
        search: '',
      })),
    ],
    remotePatterns: supabaseUrl
      ? [
          {
            protocol: supabaseUrl.protocol === 'https:' ? 'https' : 'http',
            hostname: supabaseUrl.hostname,
            port: supabaseUrl.port,
            // <bucket>/<whose>/<name>, as every upload is named.
            pathname:
              '/storage/v1/object/public/+([a-z-])/+([0-9a-f-])/+([0-9a-f-]).@(jpg|png|webp)',
            search: '',
          },
        ]
      : [],
  },
  rewrites: async () => [
    {
      source: '/photos-by-rewrite/:file*',
      destination: `${supabaseUrl?.origin}/storage/v1/object/public/:file*`,
    },
  ],
  headers: async () => [
    {
      source: '/photos-by-rewrite/:file*',
      headers: [{ key: 'Vercel-Cache-Tag', value: 'rewrite/:file*' }],
    },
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
