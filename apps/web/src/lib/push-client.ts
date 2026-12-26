import { IPHONE_ENDPOINT } from '@carza/shared';
import {
  hasPushSubscription,
  removePushSubscription,
  removePushSubscriptionsExcept,
  savePushSubscription,
} from '@/lib/actions/push';
import { iphoneApp } from '@/lib/iphone-app';

/**
 * Where this device stands on push alerts:
 * - unsupported: no push here (old browser, in-app browser, or no key on this deployment)
 * - not-yet: the iPhone app, while this deployment can't send to iPhones
 * - needs-install: iPhone/iPad Safari, which only allows push once Carza is on the Home Screen
 * - supported: can ask
 */
export type PushSupport = 'unsupported' | 'not-yet' | 'needs-install' | 'supported';

export function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function isIos() {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    // iPadOS reports itself as a Mac.
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function pushSupport(publicKey: string | null): PushSupport {
  if (iphoneApp()) return publicKey ? 'supported' : 'not-yet';
  if (!publicKey || !('serviceWorker' in navigator)) {
    return 'unsupported';
  }
  if (isIos() && !isStandalone()) return 'needs-install';
  return 'PushManager' in window && 'Notification' in window ? 'supported' : 'unsupported';
}

async function registration() {
  return (
    (await navigator.serviceWorker.getRegistration('/')) ??
    navigator.serviceWorker.register('/sw.js', { scope: '/' })
  );
}

/** The subscription this browser holds, if there is one. */
async function currentSubscription() {
  if (!('serviceWorker' in navigator && 'PushManager' in window)) return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** The address this device's alerts come to, if it has one. */
async function currentEndpoint() {
  const app = iphoneApp();
  if (!app) return (await currentSubscription())?.endpoint ?? null;
  const { token } = await app.postMessage({ do: 'alerts' });
  return token ? IPHONE_ENDPOINT + token : null;
}

/**
 * Whether the signed-in member's alerts reach this device, or are blocked in its own settings. Carza is
 * asked too: it can have dropped a device that was signed out from another one, and that device isn't told.
 */
export async function pushState(): Promise<'on' | 'off' | 'blocked'> {
  const app = iphoneApp();
  const { permission } = app ? await app.postMessage({ do: 'alerts' }) : Notification;
  if (permission === 'denied') return 'blocked';
  const endpoint = permission === 'granted' && (await currentEndpoint());
  if (!endpoint) return 'off';
  const theirs = await hasPushSubscription(endpoint);
  // An iPhone has one address for good, and Carza may still hold it for whoever used the phone before.
  if (app && theirs === false) await app.postMessage({ do: 'alerts-off' });
  return theirs ? 'on' : 'off';
}

function keyBytes(base64url: string) {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

async function subscribe(key: string) {
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(key),
    }));
  return sub.toJSON();
}

/** Asks for permission (must run from a tap) and saves this device. Returns an error message or null. */
export async function enablePush(key: string | null): Promise<string | null> {
  if (!key) return 'Alerts aren’t available yet.';
  const app = iphoneApp();
  const iphone = await app?.postMessage({ do: 'alerts-on' });
  const permission = iphone?.permission ?? (await Notification.requestPermission());
  if (permission !== 'granted') {
    return permission === 'denied'
      ? 'Alerts are blocked for Carza. Allow notifications in your browser or phone settings.'
      : 'Alerts stay off until you allow them.';
  }
  let problem = 'Couldn’t turn on alerts on this device. Try again.';
  try {
    const device = iphone ? { endpoint: IPHONE_ENDPOINT + iphone.token } : await subscribe(key);
    const result = await savePushSubscription(device);
    if (result.ok) return null;
    problem = result.error.message;
  } catch {
    // The connection dropped, or the browser refused.
  }
  // As in pushState: the address isn't this member's now.
  await app?.postMessage({ do: 'alerts-off' });
  return problem;
}

/** Stops alerts on this device by its own side alone: nothing sent to it shows any more. */
export async function silenceDevice() {
  const app = iphoneApp();
  if (app) await app.postMessage({ do: 'alerts-off' });
  else await (await currentSubscription())?.unsubscribe();
}

/** Stops alerts on this device. */
export async function disablePush(): Promise<string | null> {
  const endpoint = await currentEndpoint();
  if (!endpoint) return null;
  const result = await removePushSubscription(endpoint);
  await silenceDevice().catch(() => {});
  return result.ok ? null : result.error.message;
}

/** Stops alerts on the member's other devices, once a new password has signed those out. */
export async function disablePushElsewhere(): Promise<string | null> {
  try {
    if ((await removePushSubscriptionsExcept(await currentEndpoint())).ok) return null;
  } catch {
    // The connection dropped: the message below says what to do.
  }
  return 'Your password is changed, but your other devices may still get alerts. “Sign out of all devices” in Settings stops them.';
}
