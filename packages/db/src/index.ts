import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

export type { Database } from './database.types';
export { Constants } from './database.types';

/** A Supabase client typed against our schema. Works for the web server/browser clients and Expo. */
export type TypedClient = SupabaseClient<Database>;

type PublicSchema = Database['public'];
export type Tables<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Row'];
export type TablesInsert<T extends keyof PublicSchema['Tables']> =
  PublicSchema['Tables'][T]['Insert'];
export type TablesUpdate<T extends keyof PublicSchema['Tables']> =
  PublicSchema['Tables'][T]['Update'];
export type Enums<T extends keyof PublicSchema['Enums']> = PublicSchema['Enums'][T];

export * from './queries/search';
export * from './queries/listings';
export * from './queries/dealers';
export * from './queries/dealer-inventory';
export * from './queries/dealer-leads';
export * from './queries/dealer-team';
export * from './queries/shops';
export * from './queries/parts-shops';
export * from './queries/posts';
export * from './queries/events';
export * from './queries/reels';
export * from './queries/feed';
export * from './queries/trending';
export * from './queries/notifications';
export * from './queries/email-log';
export * from './queries/garage';
export * from './queries/part-reviews';
export * from './queries/collections';
export * from './queries/messages';
export * from './queries/profiles';
export * from './queries/suspensions';
export * from './queries/removal-requests';
export * from './queries/files';
export * from './queries/game';
export * from './queries/waitlist-game';
