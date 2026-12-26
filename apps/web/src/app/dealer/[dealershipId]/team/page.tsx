import type { Metadata } from 'next';
import { getDealershipInvitations, getDealershipTeam } from '@carza/db';
import {
  DEALER_ROLES,
  assignableRoles,
  canManageMember,
  invitationState,
  roleDescriptions,
} from '@carza/shared';
import { InviteForm, MemberControls, RevokeInvitationButton } from '@/components/dealer/team';
import {
  Blank,
  DealerHeader,
  ROLE_LABELS,
  SectionTitle,
  backTo,
  formatDay,
} from '@/components/dealer/ui';
import { requireBusinessMember } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Team' };

const pill = 'bg-muted rounded-full px-2 py-1 text-[10px] leading-none font-bold whitespace-nowrap';

/**
 * Who works at this business (a dealership, a shop) and what each of them can do; inviting, changing
 * roles, removing and revoking. For the owner and admins only: staff get a 404, and the database
 * refuses them too.
 */
export default async function TeamPage({ params }: { params: Promise<{ dealershipId: string }> }) {
  const { dealershipId } = await params;
  const { dealership, role, user, approved, tools } = await requireBusinessMember(
    dealershipId,
    'admin',
  );
  const descriptions = roleDescriptions(approved);
  const supabase = await createClient();
  const [team, invitations] = await Promise.all([
    getDealershipTeam(supabase, dealership.id),
    getDealershipInvitations(supabase, dealership.id),
  ]);
  const rank = (r: (typeof DEALER_ROLES)[number]) => -DEALER_ROLES.indexOf(r);
  const members = [...team].sort((a, b) => rank(a.role) - rank(b.role));
  const roles = assignableRoles(role);
  const now = new Date();

  return (
    <>
      <DealerHeader
        title="Team"
        dealership={dealership}
        role={role}
        back={backTo.dashboard(dealership.id)}
        tools={tools}
      />

      <section className="flex flex-col gap-3">
        <SectionTitle title="Invite Staff" />
        <InviteForm dealershipId={dealership.id} descriptions={descriptions} />
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle
          title="Team Members"
          action={<span className={pill}>{members.length}</span>}
        />
        <ul className="bg-card divide-y rounded-[14px] border px-4">
          {members.map(({ id, member, role: theirs, since }) => {
            const name = member?.display_name ?? 'Unavailable account';
            return (
              <li
                key={id}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3"
              >
                <div className="min-w-0">
                  <b className="block text-sm break-words">
                    {name}
                    {id === user.id ? (
                      <span className="text-muted-foreground font-normal"> (you)</span>
                    ) : null}
                  </b>
                  <span className="text-muted-foreground block text-xs">
                    {member ? `@${member.username} · ` : null}Joined{' '}
                    {formatDay(since, dealership.timezone)}
                  </span>
                </div>
                {canManageMember(role, theirs, id === user.id) ? (
                  <MemberControls
                    dealershipId={dealership.id}
                    userId={id}
                    name={name}
                    role={theirs}
                    roles={roles}
                  />
                ) : (
                  <span className={pill}>{ROLE_LABELS[theirs]}</span>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle
          title="Invitations"
          action={invitations.length ? <span className={pill}>{invitations.length}</span> : null}
        />
        {invitations.length ? (
          <ul className="bg-card divide-y rounded-[14px] border px-4">
            {invitations.map((invitation) => {
              const expired = invitationState(invitation, now) === 'expired';
              return (
                <li
                  key={invitation.id}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3"
                >
                  <div className="min-w-0">
                    <b className="block text-sm break-all">{invitation.email}</b>
                    <span className="text-muted-foreground block text-xs">
                      {ROLE_LABELS[invitation.role]} ·{' '}
                      {expired
                        ? 'Expired'
                        : `Expires ${formatDay(invitation.expiresAt, dealership.timezone)}`}
                    </span>
                  </div>
                  <RevokeInvitationButton invitationId={invitation.id} expired={expired} />
                </li>
              );
            })}
          </ul>
        ) : (
          <Blank>No invitations waiting.</Blank>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle title="Roles" />
        <dl className="bg-card divide-y rounded-[14px] border px-4 text-sm">
          {[...DEALER_ROLES].reverse().map((r) => (
            <div key={r} className="grid grid-cols-[64px_minmax(0,1fr)] gap-3 py-3">
              <dt className="font-bold">{ROLE_LABELS[r]}</dt>
              <dd className="text-muted-foreground">{descriptions[r]}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
