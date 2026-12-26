import 'server-only';
import { createSign } from 'node:crypto';
import { connect } from 'node:http2';
import { IPHONE_ENDPOINT } from '@carza/shared';
import { serverEnv } from '@/env/server';

/** The iPhone app (apps/ios), by the name Apple knows it under. */
export const IPHONE_APP_ID = 'com.carzaapp.app';

/** Whether this deployment can send alerts to iPhones: Carza's key for Apple's push service is here. */
export function canAlertIphones() {
  return appleKey() !== null;
}

function appleKey() {
  const { APPLE_TEAM_ID: team, APNS_KEY_ID: id, APNS_PRIVATE_KEY: pem } = serverEnv;
  // The key is lines of text; pasted into a setting they can end up as one, with \n between them.
  return team && id && pem ? { team, id, pem: pem.replaceAll('\\n', '\n') } : null;
}

// Apple takes a signature for an hour, and turns a sender away who makes new ones all the time.
const SIGNATURE_MS = 45 * 60_000;
let signed: { token: string; at: number } | null = null;

/** Null when there is no key, or something else was pasted in its place. */
function signature() {
  const key = appleKey();
  if (!key) return null;
  if (signed && Date.now() - signed.at < SIGNATURE_MS) return signed.token;
  const at = Date.now();
  const words = [
    { alg: 'ES256', kid: key.id },
    { iss: key.team, iat: Math.floor(at / 1000) },
  ]
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .join('.');
  try {
    const proof = createSign('SHA256')
      .update(words)
      .sign({ key: key.pem, dsaEncoding: 'ieee-p1363' }, 'base64url');
    signed = { token: `${words}.${proof}`, at };
    return signed.token;
  } catch {
    console.error('APNS_PRIVATE_KEY is not a key: no alerts to iPhones');
    return null;
  }
}

/** What Apple says about a phone that no longer has the app, or whose owner turned its alerts off. */
const GONE = /^(Unregistered|ExpiredToken|BadDeviceToken|DeviceTokenNotForTopic)$/;

/**
 * Sends one alert to a member's iPhones, over one connection. Answers with the phones Apple says are gone,
 * so that Carza forgets them, and how many it couldn't reach.
 */
export async function alertIphones<Phone extends { endpoint: string }>(
  phones: Phone[],
  alert: { title: string; body: string; url: string; tag: string },
) {
  const proof = phones.length ? signature() : null;
  if (!proof) return { gone: [], failed: phones.length };

  const apple = connect(new URL(IPHONE_ENDPOINT).origin);
  apple.on('error', () => {}); // each alert below learns of it by itself
  const headers = {
    ':method': 'POST',
    authorization: `bearer ${proof}`,
    'apns-topic': IPHONE_APP_ID,
    'apns-push-type': 'alert',
    'apns-expiration': Math.floor(Date.now() / 1000) + 24 * 60 * 60,
    // A newer alert about the same thing takes the older one's place.
    'apns-collapse-id': alert.tag.slice(0, 64),
  };
  const payload = JSON.stringify({
    aps: { alert: { title: alert.title, body: alert.body }, sound: 'default' },
    url: alert.url,
  });

  const send = (phone: Phone) =>
    new Promise<'sent' | 'gone' | 'failed'>((resolve) => {
      let status = 0;
      let answer = '';
      const request = apple.request({ ...headers, ':path': new URL(phone.endpoint).pathname });
      request.setEncoding('utf8');
      request.on('response', (head) => (status = head[':status'] ?? 0));
      request.on('data', (chunk: string) => (answer += chunk));
      request.on('error', () => {});
      request.setTimeout(10_000, () => request.destroy());
      // Comes last whatever happened: an answer, a dropped connection or no answer in time.
      request.on('close', () => {
        if (status === 200) return resolve('sent');
        const reason = /"reason":"(\w+)"/.exec(answer)?.[1] ?? 'no answer';
        if (GONE.test(reason)) return resolve('gone');
        console.error('apple refused an alert', { status, reason });
        resolve('failed');
      });
      request.end(payload);
    });

  const results = await Promise.all(phones.map(send));
  apple.destroy();
  return {
    gone: phones.filter((_, i) => results[i] === 'gone'),
    failed: results.filter((result) => result === 'failed').length,
  };
}
