// A parts business's prices on Carza's catalog: what a price is, and what a link must be. Carza sells
// nothing and takes no payment: a price is the seller's own, and its link goes to the seller's own
// website, where the member buys. The database applies the same rules (the checks on part_offers and
// private.same_site); these give the forms their answers before anything is sent.

/** One cent to $100,000: the range the database accepts for a part's price. */
export const PART_PRICE_MIN_CENTS = 1;
export const PART_PRICE_MAX_CENTS = 10_000_000;

/**
 * A price as someone types it ("675", "89.5", "$1,299.99"), in cents. Null if it isn't a price: a
 * negative, a third decimal, letters, or thousands separators in the wrong place.
 */
export function parsePartPrice(text: string): number | null {
  const match = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const dollars = Number((match[1] ?? '').replaceAll(',', ''));
  const cents = Number((match[2] ?? '').padEnd(2, '0'));
  const total = dollars * 100 + cents;
  return Number.isSafeInteger(total) ? total : null;
}

/** A price in cents as a form field shows it for editing: "675", "89.50". */
export const partPriceField = (cents: number) => (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);

// A plain host name, exactly as private.url_host() in the database reads one: labels of letters, digits
// and hyphens, at least two of them, the last one starting with a letter (so never an IP address). No
// port, no user name, nothing a browser could read differently.
const HOST =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * The host of a web address, in lower case and without one leading "www.": "https://www.Example.com/x"
 * is "example.com". Null unless the address is http(s) on a plain host name (see HOST): what follows
 * "://" up to the first "/", "?" or "#" must be the host and nothing else.
 */
export function siteHost(address: string | null | undefined): string | null {
  const match = /^https?:\/\/([^/?#]+)/i.exec((address ?? '').trim());
  const host = match?.[1]?.toLowerCase();
  if (!host || !HOST.test(host)) return null;
  return host.startsWith('www.') && HOST.test(host.slice(4)) ? host.slice(4) : host;
}

/**
 * Whether `url` is on the business's own website: the same host (with or without "www."), or a
 * subdomain of it ("shop.example.com" for "example.com"). "example.com.evil.com" and
 * "evil-example.com" are other sites. A business with no website has no links at all.
 */
export function isSameSite(url: string, website: string | null | undefined) {
  const host = siteHost(url);
  const site = siteHost(website);
  return host !== null && site !== null && (host === site || host.endsWith(`.${site}`));
}

/** The longest link the database keeps. */
export const PART_LINK_MAX_LENGTH = 500;

/**
 * Whether `url` can be a part's link at all: a full https address on a plain host name, with no
 * spaces, control characters or backslashes anywhere in it. (Whether it is on the seller's own website
 * is a second question: isSameSite.)
 */
export function isPartLink(url: string) {
  return (
    url.length >= 12 &&
    url.length <= PART_LINK_MAX_LENGTH &&
    /^https:\/\//i.test(url) &&
    !/[\s\p{Cc}\\]/u.test(url) &&
    siteHost(url) !== null
  );
}
