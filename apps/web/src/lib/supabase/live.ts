import type { RealtimeChannel } from '@supabase/supabase-js';
import { createClient } from './browser';

/**
 * Opens a live channel as the signed-in member, and returns how to close it.
 *
 * A channel joins with the session the client holds at that moment, and keeps it: one opened as the page
 * loads, before the client has read the session, joins as a visitor and never hears a message.
 */
export function openLiveChannel(
  open: (supabase: ReturnType<typeof createClient>) => RealtimeChannel,
) {
  const supabase = createClient();
  let channel: RealtimeChannel | null = null;
  let closed = false;
  void supabase.auth.getSession().then(({ data }) => {
    if (closed || !data.session) return;
    // Given the session itself, it counts from here on, not after a wait of its own.
    void supabase.realtime.setAuth(data.session.access_token);
    channel = open(supabase);
  });
  return () => {
    closed = true;
    if (channel) void supabase.removeChannel(channel);
  };
}
