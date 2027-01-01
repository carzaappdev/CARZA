import { expect, it, vi } from 'vitest';
import { saidMinor } from './takedown';

vi.mock('@/env/client', () => ({
  clientEnv: {
    NEXT_PUBLIC_SITE_URL: 'https://carza.test',
    NEXT_PUBLIC_SUPABASE_URL: 'https://db.test',
  },
}));

const page = (n: number) => `https://carza.test/p/0f81c2d4-1b2a-4c3d-8e4f-5a6b7c8d9e0${n}`;

it('takes the word of any request that names one of the same things', () => {
  const both = { location: `${page(1)} and ${page(2)}`, minor: false };
  const says = (location: string) => saidMinor(both, [both, { location, minor: true }]);
  expect(says(page(2))).toBe(true);
  expect(says(`First ${page(3)}, then ${page(1)}.`)).toBe(true);
  expect(says(page(3))).toBe(false);
  expect(says('Somewhere on Carza')).toBe(false);
  const nowhere = { location: 'Somewhere on Carza', minor: false };
  expect(saidMinor(nowhere, [{ ...nowhere, minor: true }])).toBe(false);
  expect(saidMinor({ ...nowhere, minor: true }, [])).toBe(true);
});
