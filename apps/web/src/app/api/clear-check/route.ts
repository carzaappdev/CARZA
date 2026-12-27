import type { TypedClient } from '@carza/db';
import { deleteFiles } from '@/lib/stored-files';

// Temporary, on a test branch only: `deleteFiles` on Vercel as the actions call it, for the sample
// collection's photo, with a Storage that only says that the file went.
const FILE = '6c87e38b-5b9b-47f3-9d5f-6a7710ee9628/9077e562-f972-44de-a96e-dd0b6afbe97b.jpg';
const remove = (paths: string[]) =>
  Promise.resolve({ data: paths.map((name) => ({ name })), error: null });
const client = { storage: { from: () => ({ remove }) } } as unknown as TypedClient;

export const dynamic = 'force-dynamic';

export async function GET() {
  const start = Date.now();
  const all = await deleteFiles(client, 'post-photos', [FILE]);
  return Response.json({ all, ms: Date.now() - start });
}
