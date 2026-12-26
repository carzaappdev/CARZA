/** "a.jpg", "a.jpg and b.jpg", "a.jpg, b.jpg, c.jpg and 4 more". */
function listed(names: readonly string[]): string {
  const long = names.length > 4;
  const shown = names.slice(0, long ? 3 : -1);
  const last = long ? `${names.length - 3} more` : names.at(-1);
  return shown.length ? `${shown.join(', ')} and ${last}` : `${last}`;
}

/**
 * What to tell someone who picked several photos about the ones that were not added, by name, so they
 * know which to pick again. Null when all of them were.
 */
export function photosLeftOut({
  unreadable,
  notSent,
  why,
  over,
  max,
}: {
  /** Files that aren't photos the browser can read. The others go on without them. */
  unreadable: readonly string[];
  /** Files that didn't make it up, and what stopped them. */
  notSent: readonly string[];
  why: string | null;
  /** How many were more than there was room for, and how many photos there is room for in all. */
  over: number;
  max: number;
}): string | null {
  const several = unreadable.length > 1;
  const parts = [
    unreadable.length
      ? `${several ? 'Not photos' : 'Not a photo'} we can read: ${listed(unreadable)}. Add ${several ? 'them' : 'it'} again as a JPEG or PNG.`
      : null,
    why,
    notSent.length ? `Not added: ${listed(notSent)}.` : null,
    over > 0 ? `${over} more didn’t fit: ${max} photos is the most.` : null,
  ];
  return parts.filter(Boolean).join(' ') || null;
}
