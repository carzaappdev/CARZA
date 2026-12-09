'use server';

import { revalidatePath } from 'next/cache';
import { getMyDealerships, type Enums } from '@carza/db';
import {
  DEALER_DRAFT_KEY,
  dealerApplicationSchema,
  dealerApplicationUpdateSchema,
  dealerDocumentIdSchema,
  dealerDocumentSchema,
  fail,
  ok,
  reviewDealerApplicationSchema,
  type ActionResult,
} from '@carza/shared';
import { getUser, isAdmin } from '@/lib/auth';
import { applicationArgs, dealerDraft } from '@/lib/dealer-application';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

const firstIssue = (error: { issues: { message: string }[] }) =>
  error.issues[0]?.message ?? 'Check the form and try again.';

/** Friendly copy for what the application functions refuse. Their P0001 messages are written for people. */
function applicationError(error: { code: string; message: string }, userId: string) {
  if (error.code === 'P0001') return fail('CONFLICT', error.message);
  if (error.code === 'CZ429')
    return fail('RATE_LIMITED', 'Too many applications today. Try again tomorrow.');
  if (error.code === '42501')
    return fail('FORBIDDEN', 'This application can’t be changed right now.');
  console.error('dealer application failed', { code: error.code, userId });
  return fail('INTERNAL', 'Couldn’t send your application. Try again.');
}

/**
 * Applies for a dealership. The database makes the applicant its owner and leaves it pending: private,
 * and unable to use Dealer Tools, until a Carza admin approves it. Nobody can approve their own.
 */
export async function submitDealerApplication(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  const parsed = dealerApplicationSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');

  const supabase = await createClient();
  const args = await applicationArgs(supabase, parsed.data);
  if (!args) return fail('VALIDATION', 'We don’t recognise that ZIP code.');
  const { data, error } = await supabase.rpc('submit_dealer_application', args);
  if (error) return applicationError(error, user.id);
  // A draft saved at sign-up has done its job.
  if (dealerDraft(user)) await supabase.auth.updateUser({ data: { [DEALER_DRAFT_KEY]: null } });
  return ok({ id: String(data) });
}

export type FinishProblem = 'invalid' | 'zip' | 'conflict' | 'limit' | 'failed';

/**
 * Sends the application a new dealer account saved for itself on Create Dealer Account, now that the
 * person is signed in (so, where confirmation is on, has proved the business email is theirs), and
 * clears the draft. It takes no input: it only ever submits the signed-in person's own draft, checked
 * in full here and again by the database, which also refuses a second open application. So calling it
 * twice, or being made to call it, can't do anything the person didn't already ask for.
 */
export async function finishDealerApplication(): Promise<
  ActionResult<{ problem: FinishProblem | null }>
> {
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');
  const draft = dealerDraft(user);
  if (!draft) return ok({ problem: null });

  const supabase = await createClient();
  const memberships = await getMyDealerships(supabase, user.id);
  const alreadyOpen = memberships.some(
    (m) => m.role === 'owner' && (m.status === 'pending' || m.status === 'needs_info'),
  );
  if (!alreadyOpen) {
    // Anything wrong leaves the draft in place, so the form opens filled in to fix and send again.
    const parsed = dealerApplicationSchema.safeParse(draft);
    if (!parsed.success) return ok({ problem: 'invalid' });
    const args = await applicationArgs(supabase, parsed.data);
    if (!args) return ok({ problem: 'zip' });
    const { error } = await supabase.rpc('submit_dealer_application', args);
    if (error) {
      if (error.code === 'P0001') return ok({ problem: 'conflict' });
      if (error.code === 'CZ429') return ok({ problem: 'limit' });
      console.error('finishDealerApplication failed', { code: error.code, userId: user.id });
      return ok({ problem: 'failed' });
    }
  }
  await supabase.auth.updateUser({ data: { [DEALER_DRAFT_KEY]: null } });
  return ok({ problem: null });
}

/** Corrects an application that is still open and sends it back to Carza. Its owner only. */
export async function updateDealerApplication(input: unknown): Promise<ActionResult<null>> {
  const parsed = dealerApplicationUpdateSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');

  const supabase = await createClient();
  const args = await applicationArgs(supabase, parsed.data);
  if (!args) return fail('VALIDATION', 'We don’t recognise that ZIP code.');
  const { error } = await supabase.rpc('update_dealer_application', {
    p_dealership_id: parsed.data.dealershipId,
    ...args,
    p_note: parsed.data.note,
  });
  if (error) return applicationError(error, user.id);
  revalidatePath('/dealer/application');
  return ok(null);
}

/**
 * Records a verification document that was just uploaded to the private bucket. RLS allows it only for
 * the dealership's owner, and the path must sit in that dealership's own folder.
 */
export async function addDealerDocument(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = dealerDocumentSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');
  const d = parsed.data;
  if (!d.path.startsWith(`${d.dealershipId}/`))
    return fail('VALIDATION', 'That upload isn’t valid.');

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('dealer_documents')
    .insert({
      dealership_id: d.dealershipId,
      kind: d.kind,
      storage_path: d.path,
      file_name: d.fileName,
      content_type: d.contentType,
    })
    .select('id')
    .single();
  if (error) {
    if (error.code === 'CZ409')
      return fail('CONFLICT', 'An application can have up to 12 documents.');
    if (error.code === '42501') return fail('FORBIDDEN', 'You can’t add documents here.');
    console.error('addDealerDocument failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t save that document. Try again.');
  }
  revalidatePath('/dealer/application');
  return ok({ id: data.id });
}

/** Removes a document from an application that is still open, and deletes the file. */
export async function removeDealerDocument(input: unknown): Promise<ActionResult<null>> {
  const parsed = dealerDocumentIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('dealer_documents')
    .delete()
    .eq('id', parsed.data.documentId)
    .select('storage_path')
    .maybeSingle();
  if (error) {
    console.error('removeDealerDocument failed', { code: error.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t remove that document. Try again.');
  }
  // No row back: it isn't theirs, or Carza has already decided on this application.
  if (!data) return fail('FORBIDDEN', 'This document can’t be removed.');
  // The file goes with its row, removed by the server: nobody at the dealership can delete (and so
  // replace) a stored document themselves. The path is the one on the row just deleted.
  await createAdminClient()?.storage.from('dealer-documents').remove([data.storage_path]);
  revalidatePath('/dealer/application');
  return ok(null);
}

/**
 * A link to open one verification document, good for one minute. The file is private: the database
 * lets the dealership's owner and Carza admins read the row, and Storage applies the same rule to the
 * file, as this user. Nobody else gets a link.
 */
export async function openDealerDocument(input: unknown): Promise<ActionResult<{ url: string }>> {
  const parsed = dealerDocumentIdSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', 'That request wasn’t valid.');
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Log in first.');

  const supabase = await createClient();
  const { data: doc } = await supabase
    .from('dealer_documents')
    .select('storage_path')
    .eq('id', parsed.data.documentId)
    .maybeSingle();
  if (!doc) return fail('NOT_FOUND', 'That document isn’t available.');
  const { data, error } = await supabase.storage
    .from('dealer-documents')
    .createSignedUrl(doc.storage_path, 60);
  if (error || !data) return fail('NOT_FOUND', 'That document isn’t available.');
  return ok({ url: data.signedUrl });
}

/**
 * Carza's decision on a dealership: approve, ask for more, decline, suspend, reinstate, reopen. Admins
 * only, never for a dealership they belong to; the database checks both again and records the decision.
 */
export async function reviewDealerApplication(
  input: unknown,
): Promise<ActionResult<{ status: Enums<'verification_status'> }>> {
  const parsed = reviewDealerApplicationSchema.safeParse(input);
  if (!parsed.success) return fail('VALIDATION', firstIssue(parsed.error));
  const user = await getUser();
  if (!user) return fail('UNAUTHENTICATED', 'Sign in first.');
  if (!(await isAdmin())) return fail('FORBIDDEN', 'Only Carza admins can review dealerships.');

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('review_dealer_application', {
    p_dealership_id: parsed.data.dealershipId,
    p_action: parsed.data.action,
    p_seen_version: parsed.data.seenVersion,
    p_message: parsed.data.message,
    p_internal_note: parsed.data.internalNote,
  });
  if (error || !data) {
    // P0001 (wrong state, no documents yet) and 22023 (no reason given) are written for people.
    if (error?.code === 'P0001' || error?.code === '22023') return fail('CONFLICT', error.message);
    if (error?.code === '42501') return fail('FORBIDDEN', error.message);
    if (error?.code === 'P0002') return fail('NOT_FOUND', 'That dealership no longer exists.');
    console.error('reviewDealerApplication failed', { code: error?.code, userId: user.id });
    return fail('INTERNAL', 'Couldn’t save the decision. Try again.');
  }
  revalidatePath('/account/dealer-applications');
  return ok({ status: data });
}
