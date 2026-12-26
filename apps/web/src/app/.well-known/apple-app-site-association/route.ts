import { serverEnv } from '@/env/server';
import { IPHONE_APP_ID } from '@/lib/apns';

/**
 * Names the iPhone app as Carza's own. With it iOS opens links to Carza in the app, and lets Google and
 * Apple sign-in come back to it. Not there until Carza's Apple developer account is (its team ID).
 */
export function GET() {
  if (!serverEnv.APPLE_TEAM_ID) return new Response(null, { status: 404 });
  const app = `${serverEnv.APPLE_TEAM_ID}.${IPHONE_APP_ID}`;
  return Response.json({
    applinks: {
      details: [
        {
          appIDs: [app],
          components: [
            // A sign-in ends in the browser it began in.
            { '/': '/auth/callback*', exclude: true },
            { '/': '/api/*', exclude: true },
            { '/': '*' },
          ],
        },
      ],
    },
    webcredentials: { apps: [app] },
  });
}
