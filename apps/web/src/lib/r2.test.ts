import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropKept, getKept, keep, listKept, moveKept } from './r2';

vi.mock('server-only', () => ({}));
vi.mock('@/env/server', () => ({
  serverEnv: {
    // As Cloudflare shows it for a bucket: with the bucket's name, which is one too many.
    R2_ENDPOINT: 'https://account.r2.test/carza-backup',
    R2_ACCESS_KEY_ID: 'an-access-key-id',
    R2_SECRET_ACCESS_KEY: 'a-secret-access-key-of-the-usual-size',
  },
}));

const answer = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();
const authorization = () =>
  new Headers(answer.mock.calls.at(-1)?.[1].headers).get('authorization') ?? '';

const page = (names: string[], next = '') =>
  new Response(
    `<ListBucketResult>${names
      .map(
        (name) =>
          `<Contents><Key>${name}</Key><Size>5</Size><LastModified>2026-12-25T09:40:00.000Z</LastModified></Contents>`,
      )
      .join(
        '',
      )}${next && `<NextContinuationToken>${next}</NextContinuationToken>`}</ListBucketResult>`,
  );

describe('the backup’s storage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-26T09:40:05Z') });
    vi.stubGlobal('fetch', answer);
    answer.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // What Amazon's own signer (botocore 1.45.8) makes of the same two requests.
  it('signs a request the way S3 does', async () => {
    answer.mockImplementation(() => Promise.resolve(new Response()));
    await keep('files/post-photos/a/1.webp', 'photo', {
      'content-type': 'image/webp',
      'content-length': '5',
    });
    expect(authorization()).toBe(
      'AWS4-HMAC-SHA256 Credential=an-access-key-id/20261226/auto/s3/aws4_request, SignedHeaders=content-length;content-type;host;x-amz-content-sha256;x-amz-date, Signature=d82c72876a9f891e95f48a5c9191d4cf540c34c6c2ffbca190da6fd24598039d',
    );
    answer.mockResolvedValueOnce(page([], 'a+b/c=')).mockResolvedValueOnce(page([]));
    await listKept('files/');
    expect(authorization()).toBe(
      'AWS4-HMAC-SHA256 Credential=an-access-key-id/20261226/auto/s3/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=f4ab3064834f892d9f908687b4b5d7cb1ccd937d2a384807af69b29ab88fdeae',
    );
  });

  it('reads a list to its end', async () => {
    answer
      .mockResolvedValueOnce(page(['files/a', 'files/b'], 'more'))
      .mockResolvedValueOnce(page(['files/c']));
    const kept = await listKept('files/');
    expect([...kept.keys()]).toEqual(['files/a', 'files/b', 'files/c']);
    expect(kept.get('files/c')).toEqual({ bytes: 5, since: Date.parse('2026-12-25T09:40:00Z') });
    expect(answer.mock.calls[1]?.[0].searchParams.get('continuation-token')).toBe('more');
  });

  it('has nobody keep a copy of a file that passes through', async () => {
    answer.mockImplementation(() => Promise.resolve(new Response()));
    await keep('files/a', 'a long video', {});
    await getKept('files/a');
    for (const [, init] of answer.mock.calls)
      expect(init).toMatchObject({
        redirect: 'error',
        window: null,
        signal: expect.any(AbortSignal),
      });
  });

  it('waits long for a file, and for nothing else', async () => {
    answer.mockImplementation(() => Promise.resolve(new Response('<ETag>')));
    const patience = vi.spyOn(AbortSignal, 'timeout');
    await keep('files/a', 'a long video', {});
    await getKept('deleted/a');
    expect(patience.mock.calls.flat()).toEqual([300_000, 300_000]);
    patience.mockClear();
    await getKept('status.json');
    await listKept('files/');
    await dropKept('files/a');
    expect(patience.mock.calls.flat()).toEqual([10_000, 10_000, 10_000]);
  });

  it('never takes a refusal for an empty list', async () => {
    answer.mockImplementation(() =>
      Promise.resolve(new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 })),
    );
    await expect(listKept('files/')).rejects.toThrow('403 AccessDenied');
    await expect(getKept('files/a')).rejects.toThrow('403 AccessDenied');
  });

  it('says when a file isn’t there, and when a condition isn’t met', async () => {
    answer.mockResolvedValueOnce(new Response('', { status: 404 }));
    expect(await getKept('files/a')).toBeNull();
    answer.mockResolvedValueOnce(new Response('', { status: 412 }));
    expect(await keep('status.json', '{}', { 'if-none-match': '*' })).toBe(false);
  });

  it('only deletes the old one once a copy is made', async () => {
    answer.mockResolvedValueOnce(new Response('<Error><Code>InternalError</Code></Error>'));
    await expect(moveKept('files/a', 'deleted/a')).rejects.toThrow('not copied');
    expect(answer).toHaveBeenCalledTimes(1);
  });
});
