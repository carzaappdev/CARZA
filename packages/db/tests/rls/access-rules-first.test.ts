import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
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

const worksAt = (role: string, column = 'dealership_id') =>
  `(private.works_at(${column}, '${role}'::dealer_role, $) IS NOT NULL)`;
const ownerOrCarza = `($ OR ${worksAt('owner')})`;
const ownRow = (column = 'user_id') => `private.is_viewer(${column}, $)`;
const publishedShop = `(((NOT paused) AND private.is_published(status)) OR $ OR ${worksAt('staff')})`;
const ofPublishedShop = (kind: 'service' | 'parts') =>
  `((private.is_published_${kind}_shop(dealership_id) IS NOT NULL) OR $ OR ${worksAt('staff')})`;
const business = ['name', 'description', 'phone', 'website', 'postal_code', 'city', 'region'];
const nobody = '00000000-0000-0000-0000-000000000000';

// The API doesn't show how the database carries out a read, so these ask the local database itself.
const privateRows: PrivateRows[] = [
  {
    table: 'messages',
    // `$`: whether the reader is suspended.
    rule: '$ AND private.is_conversation_member(conversation_id)',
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
    rule: worksAt('admin'),
    columns: ['email'],
    asked: "email = any ('{a}') and accepted_at is null",
    changes: ['delete from public.dealership_invitations'],
  },
  {
    table: 'profile_private',
    rule: ownRow(),
    columns: ['postal_code', 'location', 'invited_by'],
    changes: ["update public.profile_private set postal_code = '78701'"],
  },
  {
    table: 'notifications',
    rule: ownRow(),
    columns: ['data'],
    asked: "emailed_at = any ('{2030-01-01}')",
    changes: [
      'delete from public.notifications',
      'update public.notifications set read_at = now()',
    ],
  },
  {
    table: 'push_subscriptions',
    rule: ownRow(),
    columns: ['endpoint', 'p256dh', 'auth'],
    changes: ['delete from public.push_subscriptions'],
  },
  {
    table: 'vehicle_search_recents',
    rule: ownRow(),
    columns: ['searches'],
    asked: "updated_at = any ('{2030-01-01}')",
    changes: [
      'delete from public.vehicle_search_recents',
      "update public.vehicle_search_recents set searches = '[]'",
    ],
  },
  {
    table: 'game_scores',
    rule: `($ OR ${ownRow()})`,
    columns: ['best_score', 'best_at', 'run_started_at', 'removed_at'],
    asked: "best_score = any ('{1}') and best_at = any ('{2030-01-01}')",
  },
  {
    table: 'reports',
    rule: `($ OR ${ownRow('reporter_id')})`,
    columns: ['reporter_id', 'target_id', 'details', 'target_snapshot', 'resolved_by'],
    asked: `reporter_id = any ('{${nobody}}') and target_id = any ('{${nobody}}')`,
  },
  {
    table: 'test_drive_requests',
    rule: `(${ownRow('requester_id')} OR ${worksAt('staff')})`,
    columns: ['proposed_times', 'confirmed_time', 'confirmed_end', 'requester_note', 'dealer_note'],
  },
  {
    table: 'listing_sales',
    rule: `($ OR ${worksAt('staff')})`,
    columns: ['amount_cents', 'note', 'recorded_by'],
  },
  {
    table: 'listing_views_daily',
    rule: '($ OR (private.sells_listing(listing_id, $) IS NOT NULL))',
    columns: ['views'],
    asked: "views = any ('{1}')",
  },
  {
    table: 'listings',
    rule: `(private.is_published(status) OR $ OR ${ownRow('seller_user_id')} OR ${worksAt('staff', 'seller_dealership_id')})`,
    columns: ['description', 'stock_number'],
    changes: ['delete from public.listings', "update public.listings set description = 'a'"],
    visitors: true,
  },
  {
    table: 'vehicles',
    rule: `((private.is_published_vehicle(id) IS NOT NULL) OR $ OR ${ownRow('owner_user_id')} OR ${worksAt('staff', 'owner_dealership_id')})`,
    columns: ['vin'],
    changes: ['delete from public.vehicles', 'update public.vehicles set mileage = 1'],
    visitors: true,
  },
  {
    table: 'listing_photos',
    rule: '((private.is_published_listing(listing_id) IS NOT NULL) OR $ OR (private.sells_listing(listing_id, $) IS NOT NULL))',
    columns: ['storage_path'],
    changes: ['delete from public.listing_photos'],
    visitors: true,
  },
  {
    table: 'dealerships',
    rule: `(private.is_published(verification_status) OR $ OR ${worksAt('staff', 'id')})`,
    columns: [...business, 'address_line1', 'address_line2', 'location'],
    changes: ["update public.dealerships set phone = 'a'"],
    visitors: true,
  },
  {
    table: 'service_shops',
    rule: publishedShop,
    columns: [...business, 'address_line1', 'address_line2'],
    changes: ["update public.service_shops set phone = 'a'"],
    visitors: true,
  },
  {
    table: 'parts_shops',
    rule: publishedShop,
    columns: business,
    changes: ["update public.parts_shops set phone = 'a'"],
    visitors: true,
  },
  {
    table: 'service_shop_portfolio',
    rule: ofPublishedShop('service'),
    columns: ['storage_path', 'poster_path'],
    changes: ['delete from public.service_shop_portfolio'],
    visitors: true,
  },
  {
    table: 'part_offers',
    rule: ofPublishedShop('parts'),
    columns: ['price_cents', 'url'],
    asked: "price_cents = any ('{1}') and url = any ('{a}')",
    changes: ['delete from public.part_offers', 'update public.part_offers set price_cents = 1'],
    visitors: true,
  },
  {
    table: 'part_offer_photos',
    rule: ofPublishedShop('parts'),
    columns: ['storage_path'],
    changes: ['delete from public.part_offer_photos'],
    visitors: true,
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
async function query<Row>(statement: string, role: Role = 'authenticated') {
  const args = ['db', 'query', '--local', '--agent=no', '--output', 'json', statement];
  const env = { ...process.env, PGOPTIONS: `-c role=${role} -c enable_seqscan=off` };
  const { stdout } = await promisify(execFile)('supabase', args, { env });
  return JSON.parse(stdout) as Row[];
}

describe('a private row', () => {
  // Each starts a program of its own, so a few go at a time.
  it.concurrent.each(statements)(
    'is found only once its access rule allows it ($role: $what)',
    async ({ role, what, asked, rule }) => {
      const plan = await query<{ 'QUERY PLAN': string }>(
        `explain (costs off) ${what} where ${asked}`,
        role,
      );
      const firstAsked = plan
        .map((line) => line['QUERY PLAN'])
        // What is asked for is one value each. A list of several is a rule's own, or an index's.
        .find((line) => /= ANY \('\{[^,]+\}'/.test(line))
        // Whether an invitation is open isn't private: a plan may check that before anything else.
        ?.replace('(accepted_at IS NULL) AND ', '')
        .replace(/\(InitPlan \d+\)\.col1/g, '$');
      expect(firstAsked).toContain(`Filter: (${rule} AND `);
    },
  );

  it('has no statistics kept on its private columns', async () => {
    const columns = privateRows.flatMap(({ table, columns }) =>
      columns.map((column) => `('public.${table}', '${column}')`),
    );
    const kept = await query(
      `select t, c from (values ${columns.join(', ')}) v (t, c)
         left join pg_attribute on attrelid = t::regclass and attname = c
       where attstattarget is distinct from 0`,
    );
    expect(kept).toEqual([]);
  });
});
