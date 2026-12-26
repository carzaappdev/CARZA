import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import type * as Http2 from 'node:http2';
import { createServer, type Http2Server } from 'node:http2';
import { Socket, type AddressInfo } from 'node:net';
import { IPHONE_ENDPOINT } from '@carza/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Apple's side: a server of our own, which answers as Apple does by the phone's token.
let apple: Http2Server;
let asked: { path: string; headers: Record<string, unknown>; body: string }[] = [];
let port = 0;
let reachable = true;

const env: Record<string, string | undefined> = {};
vi.mock('server-only', () => ({}));
vi.mock('@/env/server', () => ({ serverEnv: env }));
vi.mock('node:http2', async (original) => {
  const http2 = await original<typeof Http2>();
  const connect = () => {
    const site = `http://127.0.0.1:${port}`;
    if (reachable) return http2.connect(site);
    // A connection that never opens. Here the wait for it is a hundred times shorter.
    const createConnection = () => Object.assign(new Socket(), { connecting: true });
    const session = http2.connect(site, { createConnection });
    const request = session.request.bind(session);
    session.request = (headers) => {
      const stream = request(headers);
      const wait = stream.setTimeout.bind(stream);
      stream.setTimeout = (ms, done) => wait(ms / 100, done);
      return stream;
    };
    return session;
  };
  return { ...http2, connect };
});
const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

const { alertIphones, canAlertIphones } = await import('./apns');

const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pem = keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const phone = (letter: string) => ({ id: letter, endpoint: IPHONE_ENDPOINT + letter.repeat(64) });
const alert = {
  title: 'Carza',
  body: 'Jordan liked your post',
  url: '/p/1',
  tag: `post_like-${'1'.repeat(80)}`,
};

beforeAll(async () => {
  const answers: Record<string, [number, string?]> = {
    a: [200],
    b: [410, 'Unregistered'],
    c: [400, 'BadDeviceToken'],
    d: [429, 'TooManyRequests'],
  };
  apple = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', () => {
      asked.push({ path: request.url, headers: request.headers, body });
      const [status, reason] = answers[request.url.at(-1) ?? ''] ?? [];
      if (!status) return response.stream.close(); // the connection breaks before an answer
      response.writeHead(status);
      response.end(reason ? JSON.stringify({ reason }) : '');
    });
  });
  await new Promise<void>((ready) => apple.listen(0, '127.0.0.1', ready));
  port = (apple.address() as AddressInfo).port;
});
afterAll(() => void apple.close());
beforeEach(() => {
  asked = [];
  Object.assign(env, {
    APPLE_TEAM_ID: 'TEAM123456',
    APNS_KEY_ID: 'KEY1234567',
    APNS_PRIVATE_KEY: pem,
  });
});

describe('alerts to iPhones', () => {
  it('carry what Apple asks for, signed with Carza’s key', async () => {
    expect(await alertIphones([phone('a')], alert)).toEqual({ gone: [], failed: 0 });
    const [sent] = asked;
    expect(sent?.path).toBe(`/3/device/${'a'.repeat(64)}`);
    expect(sent?.headers).toMatchObject({
      ':method': 'POST',
      'apns-topic': 'com.carzaapp.app',
      'apns-push-type': 'alert',
      'apns-collapse-id': alert.tag.slice(0, 64),
    });
    expect(JSON.parse(sent?.body ?? '')).toEqual({
      aps: { alert: { title: 'Carza', body: 'Jordan liked your post' }, sound: 'default' },
      url: '/p/1',
    });

    const [head = '', claims = '', proof = ''] = String(sent?.headers.authorization)
      .replace('bearer ', '')
      .split('.');
    const read = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString()) as unknown;
    expect(read(head)).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
    expect(read(claims)).toEqual({ iss: 'TEAM123456', iat: expect.any(Number) });
    const key = createPublicKey(keys.publicKey.export({ type: 'spki', format: 'pem' }).toString());
    const signed = Buffer.from(`${head}.${claims}`);
    expect(
      verify('SHA256', signed, { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(proof, 'base64url')),
    ).toBe(true);
  });

  it('say which phones are gone, and keep the ones Apple couldn’t serve this time', async () => {
    const phones = [phone('a'), phone('b'), phone('c'), phone('d'), phone('e')];
    const { gone, failed } = await alertIphones(phones, alert);
    expect(gone.map((p) => p.id)).toEqual(['b', 'c']);
    expect(failed).toBe(2);
    expect(JSON.stringify(errors.mock.calls)).not.toContain('d'.repeat(64)); // no token in the logs
  });

  it('give up after a while when Apple can’t be reached', async () => {
    reachable = false;
    expect(await alertIphones([phone('a')], alert)).toEqual({ gone: [], failed: 1 });
    reachable = true;
  });

  it('are off until all three settings are there', async () => {
    expect(canAlertIphones()).toBe(true);
    for (const name of ['APPLE_TEAM_ID', 'APNS_KEY_ID', 'APNS_PRIVATE_KEY']) {
      const kept = env[name];
      env[name] = undefined;
      expect(canAlertIphones(), name).toBe(false);
      env[name] = kept;
    }
    env.APNS_KEY_ID = undefined;
    expect(await alertIphones([phone('a')], alert)).toEqual({ gone: [], failed: 1 });
    expect(asked).toEqual([]);
  });

  it('take a key whose lines were pasted as one, and do without one that is no key', async () => {
    vi.resetModules(); // the signature is kept for a while, so a new one has to be made
    const fresh = await import('./apns');
    env.APNS_PRIVATE_KEY = 'Not a PRIVATE KEY';
    expect(await fresh.alertIphones([phone('a')], alert)).toEqual({ gone: [], failed: 1 });
    env.APNS_PRIVATE_KEY = pem.replaceAll('\n', '\\n');
    expect(await fresh.alertIphones([phone('a')], alert)).toEqual({ gone: [], failed: 0 });
  });
});
