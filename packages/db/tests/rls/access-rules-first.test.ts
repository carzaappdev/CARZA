import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

type Role = 'anon' | 'authenticated';
type PrivateRows = {
  table: string;
  /** As the database prints it. `$` is a value it works out once for the whole statement. */
  rule: string;
  /** The private columns. No statistics are kept on them. */
  columns: string[];
  /** What is asked, where it isn't a text in each of those columns. */
  asked?: string;
  /** What members can do with rows of their own besides reading them. */
  changes?: string[];
  /** Visitors read the rows that aren't private. */
  visitors?: boolean;
};

const ownerOrCarza =
  "($ OR (private.works_at(dealership_id, 'owner'::dealer_role, $) IS NOT NULL))";

// The API doesn't show how the database carries out a read, so these ask the local database itself.
const privateRows: PrivateRows[] = [
  {
    table: 'messages',
    rule: 'private.is_conversation_member(conversation_id)',
    columns: ['body'],
  },
  {
    table: 'event_invite_links',
    rule: 'private.can_manage_guests(event_id)',
    columns: ['token'],
  },
  {
    table: 'listing_private_locations',
    rule: 'private.can_manage_listing(listing_id)',
    columns: ['postal_code', 'phone', 'location'],
  },
  {
    table: 'events',
    rule: '((NOT is_private) OR $ OR (private.sees_event(id, host_id, $) IS NOT NULL))',
    columns: [
      ...['title', 'description', 'cover_path', 'timezone'],
      ...['venue_name', 'address', 'postal_code', 'city', 'region', 'location'],
    ],
    changes: ['delete from public.events', "update public.events set title = 'a'"],
    visitors: true,
  },
  {
    table: 'posts',
    rule: '((COALESCE(event_id, thread_event_id) IS NULL) OR $ OR (private.sees_event(COALESCE(event_id, thread_event_id), author_id, $) IS NOT NULL))',
    columns: ['body', 'photos', 'tags'],
    changes: ['delete from public.posts'],
    visitors: true,
  },
  {
    table: 'event_invites',
    rule: '($ OR private.is_me(user_id) OR private.can_manage_guests(event_id))',
    columns: [],
    asked: "created_at = any ('{2030-01-01}')",
    changes: [
      'delete from public.event_invites',
      'update public.event_invites set is_admin = true',
    ],
  },
  {
    table: 'dealer_applications',
    rule: ownerOrCarza,
    columns: [
      ...['legal_name', 'license_state', 'license_number', 'lot_size'],
      ...['representative_name', 'representative_title', 'review_message', 'applicant_note'],
    ],
  },
  {
    table: 'shop_applications',
    rule: ownerOrCarza,
    columns: [
      ...['legal_name', 'registration_state', 'registration_number'],
      ...['representative_name', 'representative_title', 'review_message', 'applicant_note'],
    ],
  },
  {
    table: 'dealer_documents',
    rule: ownerOrCarza,
    columns: ['storage_path', 'file_name'],
    // Not the path: it holds a random id, and has a unique index.
    asked: "file_name = any ('{a}')",
    changes: ['delete from public.dealer_documents'],
  },
  {
    table: 'dealership_audit_log',
    rule: '($ OR ((NOT internal) AND (private.sees_activity(dealership_id, entity_type, $) IS NOT NULL)))',
    columns: ['summary', 'detail', 'data'],
  },
  {
    table: 'dealership_invitations',
    rule: "(private.works_at(dealership_id, 'admin'::dealer_role, $) IS NOT NULL)",
    columns: ['email'],
    asked: "email = any ('{a}') and accepted_at is null",
    changes: ['delete from public.dealership_invitations'],
  },
];

const statements = privateRows.flatMap((row) => {
  const { table, rule, columns, changes = [], visitors } = row;
  // Costs the planner less than `=` or `<`, so a rule that comes before it comes before those too.
  const asked = row.asked ?? columns.map((c) => `${c}::text = any ('{a}')`).join(' and ');
  const read = `select from public.${table}`;
  return [
    ...[read, ...changes].map((what) => ({ role: 'authenticated' as Role, what, asked, rule })),
    ...(visitors ? [{ role: 'anon' as Role, what: read, asked, rule }] : []),
  ];
});

/** Runs one statement on the local database as a member or a visitor, by an index wherever one fits. */
function query<Row>(statement: string, role: Role = 'authenticated') {
  const args = ['db', 'query', '--local', '--agent=no', '--output', 'json', statement];
  const env = { ...process.env, PGOPTIONS: `-c role=${role} -c enable_seqscan=off` };
  return JSON.parse(
    execFileSync('supabase', args, { encoding: 'utf8', stdio: 'pipe', env }),
  ) as Row[];
}

describe('a private row', () => {
  it.each(statements)(
    'is found only once its access rule allows it ($role: $what)',
    ({ role, what, asked, rule }) => {
      const plan = query<{ 'QUERY PLAN': string }>(
        `explain (costs off) ${what} where ${asked}`,
        role,
      );
      const firstAsked = plan
        .map((line) => line['QUERY PLAN'])
        .find((line) => /= ANY \(/.test(line))
        // Whether an invitation is open isn't private: a plan may check that before anything else.
        ?.replace('(accepted_at IS NULL) AND ', '')
        .replace(/\(InitPlan \d+\)\.col1/g, '$');
      expect(firstAsked).toContain(`Filter: (${rule} AND `);
    },
  );

  it('has no statistics kept on its private columns', () => {
    const columns = privateRows.flatMap(({ table, columns }) =>
      columns.map((column) => `('public.${table}', '${column}')`),
    );
    const kept = query(
      `select t, c from (values ${columns.join(', ')}) v (t, c)
         left join pg_attribute on attrelid = t::regclass and attname = c
       where attstattarget is distinct from 0`,
    );
    expect(kept).toEqual([]);
  });
});
