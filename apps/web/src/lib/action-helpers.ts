import 'server-only';
import { revalidatePath } from 'next/cache';

// What the dealer Server Actions share. It lives outside lib/actions because a 'use server' file may
// only export async functions.

/** What to tell someone whose form a schema refused: the first thing wrong with it. */
export const firstIssue = (error: { issues: { message: string }[] }) =>
  error.issues[0]?.message ?? 'Check the form and try again.';

/** Dealer Tools show the same cars, leads and offers on several screens: all of them are refreshed. */
export const refreshDealer = (dealershipId: string) =>
  revalidatePath(`/dealer/${dealershipId}`, 'layout');
