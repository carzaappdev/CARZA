import 'server-only';
import { createHash, createHmac } from 'node:crypto';
import { serverEnv } from '@/env/server';
import { streamFetch } from '@/lib/stream-fetch';

/** The private bucket at Cloudflare R2 that holds the backup. */
const BUCKET = 'carza-backup';

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const hmac = (key: string | Buffer, text: string) =>
  createHmac('sha256', key).update(text).digest();

/** Whether the backup's settings are there. */
export const r2Ready = () =>
  Boolean(serverEnv.R2_ENDPOINT && serverEnv.R2_ACCESS_KEY_ID && serverEnv.R2_SECRET_ACCESS_KEY);

type Options = {
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: BodyInit;
  /** An answer other than a success that the caller deals with. */
  expect?: number;
};

/**
 * One request to the bucket, signed the way S3 asks (AWS Signature Version 4). Throws on any answer
 * that isn't a success, unless the caller expects it. A `key` has letters, digits and `._/-` only, as the
 * name of every file on Carza does.
 */
async function r2(
  method: string,
  key: string,
  { query = {}, headers, body, expect }: Options = {},
) {
  const url = new URL(`/${BUCKET}/${key}`, serverEnv.R2_ENDPOINT);
  const search = Object.entries(query)
    .map((pair) => pair.map(encodeURIComponent).join('='))
    .sort()
    .join('&');
  url.search = search;

  const now = new Date().toISOString().replace(/[:-]|\.\d+/g, '');
  const sent = { ...headers, 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD', 'x-amz-date': now };
  const signed = Object.entries({ ...sent, host: url.host }).sort(([a], [b]) => (a < b ? -1 : 1));
  const names = signed.map(([name]) => name).join(';');
  const request = [
    method,
    url.pathname,
    search,
    ...signed.map(([name, value]) => `${name}:${value}`),
    '',
    names,
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const scope = [now.slice(0, 8), 'auto', 's3', 'aws4_request'];
  const signingKey = scope.reduce<string | Buffer>(
    (from, part) => hmac(from, part),
    `AWS4${serverEnv.R2_SECRET_ACCESS_KEY}`,
  );
  const signature = hmac(
    signingKey,
    ['AWS4-HMAC-SHA256', now, scope.join('/'), sha256(request)].join('\n'),
  ).toString('hex');

  const answer = await streamFetch(url, {
    method,
    headers: {
      ...sent,
      'accept-encoding': 'identity', // as it is kept: packed, it would have another `etag`
      authorization: `AWS4-HMAC-SHA256 Credential=${serverEnv.R2_ACCESS_KEY_ID}/${scope.join('/')}, SignedHeaders=${names}, Signature=${signature}`,
    },
    // A long video may take its time. Everything else is quick, or something is wrong.
    signal: AbortSignal.timeout(method !== 'DELETE' && key.includes('/') ? 300_000 : 10_000),
    // `duplex`: a file is sent on while it is still arriving. The types don't know it yet.
    ...(body ? ({ body, duplex: 'half' } as RequestInit) : {}),
  });
  if (answer.ok || answer.status === expect) return answer;
  const code = /<Code>(\w+)</.exec(await answer.text())?.[1] ?? '';
  throw new Error(`Backup storage: ${method} ${key} answered ${answer.status} ${code}`);
}

const read = (xml: string, tag: string) => xml.split(`<${tag}>`)[1]?.split(`</${tag}>`)[0] ?? '';

/** Everything kept under `prefix`, by name: how big it is and since when it is there. */
export async function listKept(prefix: string) {
  const kept = new Map<string, { bytes: number; since: number }>();
  let next = '';
  do {
    const query = { 'list-type': '2', prefix, ...(next ? { 'continuation-token': next } : {}) };
    const xml = await (await r2('GET', '', { query })).text();
    for (const file of xml.split('<Contents>').slice(1))
      kept.set(read(file, 'Key'), {
        bytes: Number(read(file, 'Size')),
        since: Date.parse(read(file, 'LastModified')),
      });
    next = read(xml, 'NextContinuationToken');
  } while (next);
  return kept;
}

/** Keeps `body` under this name. Answers false when a condition in `headers` (`if-match`) isn't met. */
export const keep = async (key: string, body: BodyInit, headers: Record<string, string>) =>
  (await r2('PUT', key, { body, headers, expect: 412 })).ok;

/** What is kept under this name, or null. */
export async function getKept(key: string) {
  const answer = await r2('GET', key, { expect: 404 });
  return answer.ok ? answer : null;
}

/** Deletes it. One that isn't there is fine. */
export const dropKept = (key: string) => r2('DELETE', key);

export async function moveKept(from: string, to: string) {
  const copy = await r2('PUT', to, { headers: { 'x-amz-copy-source': `/${BUCKET}/${from}` } });
  // S3 can say in a success that it failed after all.
  if (!read(await copy.text(), 'ETag')) throw new Error(`Backup storage: ${from} was not copied`);
  await dropKept(from);
}
