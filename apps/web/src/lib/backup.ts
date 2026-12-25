import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { getFilesInUse, getMissingFiles, type FileInUse } from '@carza/db';
import { CONTACT_EMAIL } from '@carza/shared';
import { sendLoggedEmail } from '@/lib/email';
import { dropKept, getKept, keep, listKept, moveKept, r2Ready } from '@/lib/r2';
import { nameInPublic } from '@/lib/storage';
import { streamFetch } from '@/lib/stream-fetch';
import { createAdminClient } from '@/lib/supabase/admin';

/*
 * The backup of Carza's photos, videos and 3D models (Mahdy, 2026-12-25); Supabase's own backups leave
 * them out. Every night (vercel.json) each file that something on Carza uses is copied to a private
 * bucket at another company, as `files/<bucket>/<path>`. One that nothing uses anymore moves to
 * `deleted/…`, and is gone from there within 30 days of being deleted; what Carza takes down leaves at
 * once. From Reports, Carza's admins put back what storage has lost.
 */

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

const HOUR = 3_600_000;
/** With the nights around it, and one missed, this makes the 30 days that the Privacy Policy promises. */
const KEPT_AFTER_DELETING = 26 * 24 * HOUR;
/** What a run has time for: its route may take five minutes. The next one goes on with the rest. */
const TIME = 240_000;
/** By then it has failed: Vercel would end it at five minutes, and nobody would hear of it. */
const STUCK_AFTER = 285_000;
const AT_A_TIME = 8;
/** The largest file that is read back to compare it. */
const COMPARED_UP_TO = 50_000_000;
const STATUS = 'status.json';

/** How the backup is doing. It is kept beside the files. */
type Status = {
  /** When the last run began. */
  started: string;
  /** When one last left nothing out, or null. */
  complete: string | null;
  files: number;
};

async function readStatus() {
  const kept = await getKept(STATUS);
  return kept && { status: (await kept.json()) as Status, etag: kept.headers.get('etag') ?? '' };
}

/** Writes it, unless `condition` isn't met: then it answers false. */
const writeStatus = (status: Status, condition = {}) =>
  keep(STATUS, JSON.stringify(status), { 'content-type': 'application/json', ...condition });

/** Does a few at a time, and starts no new ones after `until`. Answers how many weren't done. */
async function inTime<T>(items: T[], until: number, task: (item: T) => Promise<unknown>) {
  const queue = [...items];
  let failed = 0;
  const work = async () => {
    while (Date.now() < until) {
      const item = queue.shift();
      if (item === undefined) return;
      await task(item).catch((error: unknown) => {
        failed += 1;
        console.error('backup:', error);
      });
    }
  };
  await Promise.all(Array.from({ length: AT_A_TIME }, work));
  return queue.length + failed;
}

/** Where storage has it, and a way to open it there. */
function placeOf(admin: Admin, file: string) {
  const [name = ''] = file.split('/');
  const bucket = admin.storage.from(name);
  const path = file.slice(name.length + 1);
  const open = () => bucket.download(path, { cacheNonce: randomUUID() }).asStream(); // past any cache
  return { bucket, path, open };
}

async function save(admin: Admin, { file, bytes, type }: FileInUse) {
  const { bucket, path, open } = placeOf(admin, file);
  const { data, error } = await open();
  if (data)
    await keep(`files/${file}`, data, {
      'content-type': type ?? 'application/octet-stream',
      'content-length': String(bytes),
    });
  // Deleted or taken down while it was being copied: then it has no place here either.
  const { data: there } = await bucket.exists(path);
  if (!there) await dropKept(`files/${file}`);
  else if (error) throw error;
}

async function hashOf(body: ReadableStream<Uint8Array>) {
  const hash = createHash('sha256');
  for await (const piece of body) hash.update(piece);
  return hash.digest('hex');
}

/** Reads one file back, another one every night, and compares it with the original. */
async function compareOne(admin: Admin, files: FileInUse[]) {
  const small = files.filter(({ bytes }) => (bytes ?? 0) < COMPARED_UP_TO);
  const file = small[Math.floor(Math.random() * small.length)]?.file;
  if (!file) return;
  const [original, kept] = await Promise.all([
    placeOf(admin, file).open(),
    getKept(`files/${file}`),
  ]);
  if (!original.data) return; // deleted since
  const hashes = await Promise.all([original.data, kept?.body].map((body) => body && hashOf(body)));
  if (hashes[0] !== hashes[1]) throw new Error(`The backup of ${file} isn’t the same as the file.`);
}

/** One run, if one is due. Answers how much it left out. */
async function run(admin: Admin) {
  const now = Date.now();
  const last = await readStatus();
  if (last) {
    const { started, complete } = last.status;
    // Once a night; sooner after one that left something out, but not while it may still be going on.
    const pause = complete && complete > started ? 20 * HOUR : HOUR;
    if (now - Date.parse(started) < pause) return 0;
  }
  const status = {
    complete: null,
    files: 0,
    ...last?.status,
    started: new Date(now).toISOString(),
  };
  // Of two that begin at once, only the first to write this goes on.
  const first = last ? { 'if-match': last.etag } : { 'if-none-match': '*' };
  if (!(await writeStatus(status, first))) return 0;

  const until = now + TIME;
  const [inUse, kept] = await Promise.all([getFilesInUse(admin), listKept('files/')]);
  const stored = inUse.filter(({ bytes }) => bytes !== null);
  const toSave = stored
    .filter(({ file, bytes }) => kept.get(`files/${file}`)?.bytes !== bytes)
    // A long video comes last, so that it doesn't hold up everything else.
    .sort((a, b) => (a.bytes ?? 0) - (b.bytes ?? 0));

  // What has to go goes first, however much there is to copy. A file that storage has lost is still in
  // use, so it stays.
  for (const { file } of inUse) kept.delete(`files/${file}`);
  let left = await inTime([...kept.keys()], until, (key) =>
    moveKept(key, key.replace('files/', 'deleted/')),
  );
  const deleted = await listKept('deleted/');
  const old = [...deleted.keys()].filter(
    (key) => now - (deleted.get(key)?.since ?? now) > KEPT_AFTER_DELETING,
  );
  left += await inTime(old, until, dropKept);

  left += await inTime(toSave, until, (file) => save(admin, file));
  if (!left) await compareOne(admin, stored);
  const complete = left ? status.complete : new Date().toISOString();
  await writeStatus({ ...status, complete, files: stored.length });
  console.info('backup:', { files: stored.length, saved: toSave.length, left });
  return left;
}

/**
 * The nightly run. Its route is open to anyone, so it only does something when a run is due and says
 * nothing about it. When it leaves something out or fails, Carza gets an email.
 */
export async function runBackup() {
  const admin = createAdminClient(streamFetch);
  if (!admin || !r2Ready()) return;
  try {
    const stuck = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('It got stuck.')), STUCK_AFTER).unref();
    });
    if (!(await Promise.race([run(admin), stuck]))) return;
  } catch (error) {
    console.error('backup failed', error);
  }
  await sendLoggedEmail(admin, {
    kind: 'backup_trouble',
    to: CONTACT_EMAIL,
    dedupeKey: 'backup',
    content: {
      subject: 'Carza’s backup didn’t finish',
      heading: 'Last night’s backup of photos and videos didn’t finish.',
      lines: [
        'Some files may not be in it yet. It goes on with them tomorrow night.',
        'If this email comes several days in a row, something is wrong with the backup and needs a look.',
      ],
      action: { label: 'See how it is doing', href: '/account/reports' },
      footer: 'Carza’s backup writes to this address when it leaves something out.',
    },
  });
}

/**
 * Takes files out of the backup at once, because Carza took down what they belong to. Answers whether
 * they are out.
 */
export async function dropFromBackup(files: string[]) {
  if (!r2Ready()) return true;
  // Whoever takes something down waits for this, and has more to do after it.
  const left = await inTime(files.map(nameInPublic), Date.now() + 20_000, async (file) => {
    await dropKept(`files/${file}`);
    await dropKept(`deleted/${file}`);
  });
  return left === 0;
}

/**
 * How the backup is doing, and how many files storage says it has lost. Null where there is no backup.
 * Only for Carza's admins.
 */
export async function getBackup() {
  const admin = createAdminClient(streamFetch);
  if (!admin || !r2Ready()) return null;
  const [last, missing] = await Promise.all([readStatus(), getMissingFiles(admin)]);
  return { ...last?.status, missing: missing.length };
}

/**
 * Puts back what storage has lost, as far as the backup has it. Answers how many files are back and how
 * many still aren't. Only for Carza's admins.
 */
export async function putFilesBack() {
  const admin = createAdminClient(streamFetch);
  if (!admin || !r2Ready()) throw new Error('There is no backup.');
  const back = new Set<string>();
  const left = await inTime(await getFilesInUse(admin), Date.now() + TIME, async (used) => {
    const { bucket, path, open } = placeOf(admin, used.file);
    // Each one is opened to see: storage's own list (which `exists` reads) is part of the database, so
    // after a disaster it can name files that are gone.
    const { data: there } = await open();
    if (there) return there.cancel();
    const kept = (await getKept(`files/${used.file}`)) ?? (await getKept(`deleted/${used.file}`));
    if (!kept?.body) throw new Error(`${used.file} isn’t in the backup.`);
    const { error } = await bucket.upload(path, kept.body, {
      contentType: kept.headers.get('content-type') ?? 'application/octet-stream',
      upsert: true,
    });
    if (error) throw error;
    back.add(used.file);
  });
  if (!back.size) return { back: 0, left };
  // What was taken down or deleted while this went on doesn't come back.
  const extra = new Set(back);
  for (const { file } of await getFilesInUse(admin)) extra.delete(file);
  for (const file of extra) {
    const { bucket, path } = placeOf(admin, file);
    const { error } = await bucket.remove([path]);
    if (error) throw error;
  }
  return { back: back.size - extra.size, left };
}
