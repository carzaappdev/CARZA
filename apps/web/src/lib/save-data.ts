/**
 * True when the person asked their browser to save data, or is on a slow connection: then no video is
 * downloaded that they didn't ask for. `navigator.connection` isn't in every browser or in TypeScript's
 * types.
 */
export function saveData(): boolean {
  const c = (
    navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  ).connection;
  return Boolean(c?.saveData) || /(^|-)(2g|3g)$/.test(c?.effectiveType ?? '');
}
