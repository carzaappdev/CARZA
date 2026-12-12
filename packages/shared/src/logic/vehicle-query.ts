// What a buyer types in the Marketplace search box ("Chevy Silverado", "range-rover"), made ready for
// `search_listings`, which looks for every word in the car's year, make, model and trim. The database
// ignores case, punctuation and accents by itself. A nickname is the one thing it can't know.
const NICKNAMES = new Map([
  ['chevy', 'chevrolet'],
  ['vw', 'volkswagen'],
]);

/** "Chevy Silverado!" → "chevrolet silverado". Undefined when no letter or digit was typed. */
export function vehicleSearchText(typed: string | undefined): string | undefined {
  const words = (typed ?? '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => NICKNAMES.get(word) ?? word);
  return words.length ? words.join(' ') : undefined;
}
