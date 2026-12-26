import type { Route } from 'next';

/** Bump when any legal page changes in substance. Shown at the top of each page. */
export const LEGAL_UPDATED = 'December 26, 2026';

/**
 * The version of the Terms, the Privacy Policy and the Community Guidelines people agree to when they
 * join, by the day it is published. It is kept with who agreed and when (`legal_agreements`). Bump it only
 * when members have to agree again: those who haven't are asked (`AgreeToTerms`).
 */
export const LEGAL_VERSION = '2026-12-26';
/** From when it counts for members who joined before it: a week's notice, after that day (Mahdy, 2026-12-19). */
export const LEGAL_IN_FORCE = Date.parse(LEGAL_VERSION) + 8 * 86_400_000;

export const LEGAL_LINKS: { href: Route; label: string }[] = [
  { href: '/terms', label: 'Terms' },
  { href: '/privacy', label: 'Privacy' },
  { href: '/guidelines', label: 'Community Guidelines' },
  { href: '/image-removal', label: 'Image removal' },
];

/**
 * The company users contract with, written as it is registered (Mahdy, 2026-12-15: "CARZA LLC for
 * everything legal"). Every legal page names the company through this.
 */
export const LEGAL_ENTITY = 'CARZA LLC';
/**
 * The state the company is formed in, whose law governs the Terms and whose courts they name
 * (Mahdy, 2026-12-16: "Needs to say Utah").
 */
export const LEGAL_STATE = 'Utah';

/**
 * Copyright (DMCA) agent's mailing address and phone. Federal law requires these on the site and in the
 * Copyright Office's directory (dmca.copyright.gov). A PO box or registered-agent address is fine.
 * Null until set; the Terms then show email only, which is not enough for the DMCA safe harbor.
 */
export const LEGAL_MAILING_ADDRESS: string | null = null;
export const LEGAL_PHONE: string | null = null;
