import { ZIP_CODE } from '@carza/shared';

/**
 * The buyer's last searched ZIP code, remembered so the next search and the home page start near them.
 * Set by the filter form in the browser. A ZIP code isn't sensitive, and the cookie is never trusted for
 * anything but a default.
 */
export const ZIP_COOKIE = 'carza_zip';

/** How long the ZIP code is remembered: a year. */
export const ZIP_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** The remembered ZIP code, if the cookie holds a well-formed one. */
export const validZip = (value: string | undefined) =>
  value && ZIP_CODE.test(value) ? value : undefined;

/**
 * Kept with the account once a member has said "Not now" to "Where do you drive?" on the Marketplace:
 * they are asked once, on whichever phone, and not again. (Someone with a home ZIP code saved needs
 * no mark: there is nothing to ask.)
 */
export const LOCATION_ASKED = 'location_asked';
