import type { Route } from 'next';

/** Bump when any legal page changes in substance. Shown at the top of each page. */
export const LEGAL_UPDATED = 'December 16, 2026';

export const LEGAL_LINKS: { href: Route; label: string }[] = [
  { href: '/terms', label: 'Terms' },
  { href: '/privacy', label: 'Privacy' },
  { href: '/guidelines', label: 'Community Guidelines' },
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

/** Public contact for privacy, legal and copyright notices. */
export const CONTACT_EMAIL = 'carzaapp.dev@gmail.com';

/**
 * Copyright (DMCA) agent's mailing address and phone. Federal law requires these on the site and in the
 * Copyright Office's directory (dmca.copyright.gov). A PO box or registered-agent address is fine.
 * Null until set; the Terms then show email only, which is not enough for the DMCA safe harbor.
 */
export const LEGAL_MAILING_ADDRESS: string | null = null;
export const LEGAL_PHONE: string | null = null;
