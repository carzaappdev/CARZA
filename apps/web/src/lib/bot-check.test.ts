import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBotCheck, PATIENCE_MS, type Turnstile } from './bot-check';

type Callbacks = {
  callback: (pass: string) => void;
  'error-callback': () => void;
  'expired-callback': () => void;
  'before-interactive-callback': () => void;
  'after-interactive-callback': () => void;
  size: string;
};

/** Cloudflare's script, as far as a form can tell: every render or reset is one more run. */
function setUp({ siteKey = 'a-site-key', width = 340 } = {}) {
  const seen = {
    options: null as Callbacks | null,
    drawn: 0,
    resets: 0,
    removed: 0,
    asking: false,
  };
  const api: Turnstile = {
    render: (_, options) => {
      seen.options = options as Callbacks;
      return `widget-${++seen.drawn}`;
    },
    reset: () => void (seen.resets += 1),
    remove: () => void (seen.removed += 1),
  };
  const load = vi.fn(() => Promise.resolve(api));
  const bot = createBotCheck({ siteKey, load, onAsk: (asking) => (seen.asking = asking) });
  /** Puts the form on the page. Answers what takes it off again. */
  const open = () =>
    bot.place({ closest: () => ({ clientWidth: width }) } as unknown as HTMLElement);
  const close = open();
  const widget = () => {
    if (!seen.options) throw new Error('No widget was drawn');
    return seen.options;
  };
  return { bot, open, close, load, seen, widget };
}

/** Lets what is already settled run. */
const settled = () => vi.advanceTimersByTimeAsync(0);

/** What `proof` answered, or 'waiting'. */
async function now(proof: Promise<unknown>) {
  await settled();
  return Promise.race([proof, Promise.resolve('waiting')]);
}

describe('createBotCheck', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { documentElement: { classList: { contains: () => false } } });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('does nothing without a site key', async () => {
    const { bot, load } = setUp({ siteKey: '' });
    bot.start();
    expect(await bot.proof()).toEqual({});
    expect(load).not.toHaveBeenCalled();
  });

  it('has a pass ready by the time the button is pressed', async () => {
    const { bot, load, widget } = setUp();
    bot.start();
    bot.start();
    await settled();
    expect(load).toHaveBeenCalledTimes(1);
    widget().callback('pass-1');
    expect(await bot.proof()).toEqual({ captchaToken: 'pass-1' });
  });

  it('waits for the pass when the button is pressed first', async () => {
    const { bot, widget } = setUp();
    const proof = bot.proof();
    expect(await now(proof)).toBe('waiting');
    widget().callback('pass-1');
    expect(await proof).toEqual({ captchaToken: 'pass-1' });
  });

  it('takes a new pass for every try', async () => {
    const { bot, seen, widget } = setUp();
    bot.start();
    await settled();
    widget().callback('pass-1');
    await bot.proof();
    bot.start(); // typing the password again
    bot.start();
    expect(seen.resets).toBe(1);
    const again = bot.proof();
    expect(await now(again)).toBe('waiting');
    widget().callback('pass-2');
    expect(await again).toEqual({ captchaToken: 'pass-2' });
  });

  it('never hands out a pass that has expired', async () => {
    const { bot, widget } = setUp();
    bot.start();
    await settled();
    widget().callback('pass-1');
    widget()['expired-callback']();
    const proof = bot.proof();
    expect(await now(proof)).toBe('waiting');
    widget().callback('pass-2');
    expect(await proof).toEqual({ captchaToken: 'pass-2' });
  });

  it('goes on without a pass when the script is blocked, and asks for it again next time', async () => {
    const { bot, load } = setUp();
    load.mockRejectedValueOnce(new Error('blocked'));
    expect(await bot.proof()).toEqual({});
    void bot.proof();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('goes on without a pass after an error, and starts over next time', async () => {
    const { bot, seen, widget } = setUp();
    const proof = bot.proof();
    await settled();
    widget()['error-callback']();
    expect(await proof).toEqual({});
    void bot.proof();
    expect(seen.resets).toBe(1);
  });

  it('doesn’t wait for ever, except for a person who is asked to tick the box', async () => {
    const { bot, seen, widget } = setUp();
    const proof = bot.proof();
    await vi.advanceTimersByTimeAsync(PATIENCE_MS - 1);
    widget()['before-interactive-callback']();
    expect(seen.asking).toBe(true);
    await vi.advanceTimersByTimeAsync(PATIENCE_MS * 5);
    expect(await now(proof)).toBe('waiting');
    widget()['after-interactive-callback']();
    expect(seen.asking).toBe(false);
    await vi.advanceTimersByTimeAsync(PATIENCE_MS);
    expect(await proof).toEqual({});
  });

  it('shows the box only to someone who has pressed the button', async () => {
    const { bot, seen, widget } = setUp();
    bot.start();
    await settled();
    widget()['before-interactive-callback'](); // they are still filling in the form
    expect(seen.asking).toBe(false);
    const proof = bot.proof();
    expect(seen.asking).toBe(true);
    await vi.advanceTimersByTimeAsync(PATIENCE_MS * 5);
    expect(await now(proof)).toBe('waiting');
    widget().callback('pass-1');
    expect(seen.asking).toBe(false);
    expect(await proof).toEqual({ captchaToken: 'pass-1' });
  });

  it('goes on waiting for a slow check, rather than starting it over', async () => {
    const { bot, seen, widget } = setUp();
    const proof = bot.proof();
    await vi.advanceTimersByTimeAsync(PATIENCE_MS);
    expect(await proof).toEqual({});
    const again = bot.proof();
    expect(await now(again)).toBe('waiting');
    expect(seen.resets).toBe(0);
    widget().callback('pass-1');
    expect(await again).toEqual({ captchaToken: 'pass-1' });
  });

  it('stops asking for the box when the check fails meanwhile', async () => {
    const { bot, seen, widget } = setUp();
    const proof = bot.proof();
    await settled();
    widget()['before-interactive-callback']();
    widget()['error-callback']();
    expect(await proof).toEqual({});
    expect(seen.asking).toBe(false);
  });

  it('leaves neither of two requests waiting for ever', async () => {
    const { bot, widget } = setUp();
    const first = bot.proof();
    const second = bot.proof();
    expect(await first).toEqual({});
    widget().callback('pass-1');
    expect(await second).toEqual({ captchaToken: 'pass-1' });
  });

  it('starts anew in a form that comes back (“Start over”)', async () => {
    const { bot, open, close, seen, widget } = setUp();
    bot.start();
    await settled();
    widget().callback('pass-1');
    await bot.proof();
    close();
    expect(seen.removed).toBe(1);
    open();
    const proof = bot.proof();
    await settled();
    expect(seen).toMatchObject({ drawn: 2, resets: 0 });
    widget().callback('pass-2');
    expect(await proof).toEqual({ captchaToken: 'pass-2' });
  });

  it('draws nothing in a form that is gone by the time the script is there', async () => {
    const { bot, close, seen } = setUp();
    bot.start();
    close();
    await settled();
    expect(seen.drawn).toBe(0);
  });

  it('fits the smallest phones', async () => {
    const { bot, widget } = setUp({ width: 280 });
    bot.start();
    await settled();
    expect(widget().size).toBe('compact');
  });
});

// Supabase's protection is on in production only, so a form that forgets its pass works everywhere else.
it('goes with every request Supabase asks it for', () => {
  const src = join(import.meta.dirname, '..');
  const requests =
    /\.auth\s*\.(signUp|signInWithPassword|signInWithOtp|resend|resetPasswordForEmail)\(/g;
  const forms = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !file.endsWith('.test.ts'))
    .map((file) => ({ file, code: readFileSync(join(src, file), 'utf8') }))
    .filter(({ code }) => code.match(requests));
  expect(forms.length).toBeGreaterThan(3);
  for (const { file, code } of forms)
    expect(code.match(/await bot\.proof\(\)/g)?.length, file).toBe(code.match(requests)?.length);
});
