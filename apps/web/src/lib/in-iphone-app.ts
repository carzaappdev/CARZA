import 'server-only';
import { headers } from 'next/headers';

/** Whether this page is for the iPhone app (apps/ios), which says so in its browser's name. */
export async function inIphoneApp() {
  return ((await headers()).get('user-agent') ?? '').includes('CarzaApp/');
}
