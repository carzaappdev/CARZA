import { beforeEach, expect, it, vi } from 'vitest';

// Which social sign-ins are switched on, and which browser the page is for.
let on: Record<string, boolean> = {};
let browser = '';
vi.mock('server-only', () => ({}));
vi.mock('@/env/client', () => ({
  clientEnv: {
    NEXT_PUBLIC_SUPABASE_URL: 'https://db.test',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'key',
  },
}));
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ 'user-agent': browser })),
}));
const { enabledOAuthProviders } = await import('./auth-providers');

beforeEach(() => {
  browser = 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15';
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ external: on })));
});

it('shows Google in the iPhone app only together with Apple', async () => {
  on = { google: true };
  expect(await enabledOAuthProviders()).toEqual(['google']);
  browser += ' CarzaApp/1';
  expect(await enabledOAuthProviders()).toEqual([]);
  on = { google: true, apple: true };
  expect(await enabledOAuthProviders()).toEqual(['google', 'apple']);
});
