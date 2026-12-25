import { getBackup } from '@/lib/backup';
import { RestoreFiles } from './restore-files';

/** At the end of Reports: whether the backup of photos and videos works, and the way back for lost ones. */
export async function Backup() {
  const backup = await getBackup().catch((error: unknown) => {
    console.error('backup: no status', error);
    return undefined;
  });
  return (
    <section className="mt-8">
      <h2 className="font-display mb-3 text-lg font-bold tracking-tight">Backup</h2>
      <div className="flex flex-col items-start gap-3 rounded-2xl border p-4 text-sm">
        <p>{wordsFor(backup)}</p>
        {backup?.failed?.length ? (
          <p className="max-h-40 overflow-y-auto break-all">
            Not in it, and tried again every night: {backup.failed.join(', ')}
          </p>
        ) : null}
        {backup?.missing ? (
          <p className="font-semibold">
            Files missing from Carza: {backup.missing}. The backup has {backup.restorable} of them.
          </p>
        ) : null}
        {backup?.started ? <RestoreFiles /> : null}
      </div>
    </section>
  );
}

function wordsFor(backup: Awaited<ReturnType<typeof getBackup>> | undefined) {
  if (backup === null) return 'Photos and videos aren’t backed up yet.';
  if (!backup) return 'The backup can’t be reached right now.';
  if (!backup.started) return 'The first backup of photos and videos runs tonight.';
  if (!backup.complete) return 'The first backup of photos and videos isn’t finished yet.';
  const day = new Date(backup.complete).toLocaleDateString('en-US');
  return `Last backup: ${day}, with ${backup.files} photos, videos and 3D models.`;
}
