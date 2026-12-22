import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

// The API doesn't show how the database carries out a read, so these ask the local database itself.
const privateRows = [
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
];

/** Runs one statement on the local database as a signed-in member, by an index wherever one fits. */
function query(statement: string): unknown {
  const args = ['db', 'query', '--local', '--agent=no', '--output', 'json', statement];
  const env = { ...process.env, PGOPTIONS: '-c role=authenticated -c enable_seqscan=off' };
  return JSON.parse(execFileSync('supabase', args, { encoding: 'utf8', stdio: 'pipe', env }));
}

describe('a private row', () => {
  it.each(privateRows)('is read only once its access rule allows it ($table)', (row) => {
    // Costs the planner less than `=` or `<`, so a rule that comes before it comes before those too.
    const asked = row.columns.map((c) => `${c}::text = any ('{a}')`).join(' and ');
    expect(query(`explain (costs off) select from public.${row.table} where ${asked}`)).toEqual([
      { 'QUERY PLAN': `Seq Scan on ${row.table}` },
      { 'QUERY PLAN': expect.stringContaining(`  Filter: (${row.rule} AND `) },
    ]);
  });

  it.each(privateRows)('has no statistics kept on it ($table)', ({ table, columns }) => {
    const kept = query(
      `select attname from pg_attribute where attrelid = 'public.${table}'::regclass
         and attname in ('${columns.join("', '")}') and attstattarget is distinct from 0`,
    );
    expect(kept).toEqual([]);
  });
});
