'use client';

import { useState } from 'react';
import { clientEnv } from '@/env/client';
import { createBotCheck, type Turnstile } from '@/lib/bot-check';

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SITE_KEY = clientEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
// Cloudflare asks for its script to be loaded from this exact address, never from a copy.
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let script: Promise<Turnstile> | null = null;

function loadTurnstile() {
  script ??= new Promise<Turnstile>((resolve, reject) => {
    const tag = document.createElement('script');
    const failed = () => {
      script = null; // so that the next try asks for it again
      tag.remove();
      reject(new Error('The bot check could not be loaded.'));
    };
    tag.src = SCRIPT;
    tag.async = true;
    tag.onload = () => (window.turnstile ? resolve(window.turnstile) : failed());
    tag.onerror = failed;
    document.head.append(tag);
  });
  return script;
}

/**
 * The bot check for one form (Mahdy, 2026-12-25). Every form that signs someone in, makes an account or
 * has Supabase send an email needs it, because Supabase's protection covers all of them or none:
 * `onFocus={bot.start}` on the form, `bot.place` above its button, and `await bot.proof()` spread into
 * the request's options.
 */
export function useBotCheck() {
  const [asking, setAsking] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [{ start, place, proof }] = useState(() =>
    createBotCheck({ siteKey: SITE_KEY, load: loadTurnstile, onAsk: setAsking }),
  );

  return {
    start,
    async proof() {
      setWaiting(true);
      const pass = await proof();
      setWaiting(false);
      return pass;
    },
    /** While `proof` is on its way, for a form that isn't busy by then. */
    waiting,
    place: SITE_KEY ? (
      // Out of the form's rows until there is something to tick, so it leaves no gap.
      <div className={asking ? 'flex flex-col gap-2' : 'absolute h-0 overflow-hidden'}>
        <p role="status" className="text-sm">
          {asking ? 'Tick the box, so we know you’re not a robot.' : null}
        </p>
        <div ref={place} />
      </div>
    ) : null,
  };
}
