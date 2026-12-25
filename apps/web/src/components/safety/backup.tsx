import { getBackup } from '@/lib/backup';
import { RestoreFiles } from './restore-files';

/** At the end of Reports: whether the backup of photos and videos works, and the way back for lost ones. */
export async function Backup() {
  const backup = await getBackup().catch((error: unknown) => {
    console.error('backup: no status', error);
    return 'unknown' as const;
  });
  return (
    <section className="mt-8">
      <h2 className="font-display mb-3 text-lg font-bold tracking-tight">Backup</h2>
      <div className="flex flex-col items-start gap-3 rounded-2xl border p-4 text-sm">
        <p>{wordsFor(backup)}</p>
        {backup && backup !== 'unknown' && backup.missing ? (
          <p className="font-semibold">
            {backup.missing === 1 ? '1 file is' : `${backup.missing} files are`} missing from Carza.
          </p>
        ) : null}
        {backup && backup !== 'unknown' && backup.started ? <RestoreFiles /> : null}
      </div>
    </section>
  );
}

function wordsFor(backup: Awaited<ReturnType<typeof getBackup>> | 'unknown') {
  if (!backup) return 'Photos and videos aren’t backed up yet.';
  if (backup === 'unknown') return 'The backup can’t be reached right now.';
  if (!backup.started) return 'The first backup of photos and videos runs tonight.';
  if (!backup.complete) return 'The first backup of photos and videos isn’t finished yet.';
  const day = new Date(backup.complete).toLocaleDateString('en-US');
  return `Last complete backup: ${day}, with ${backup.files} photos, videos and 3D models.`;
}
