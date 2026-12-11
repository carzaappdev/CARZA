import { DEALER_ROLES, type DealerRole } from '../constants/enums';
import type { BusinessKind } from './business-access';
import {
  OPENING_DAYS,
  openingHoursSchema,
  type OpeningDay,
  type OpeningHours,
} from '../schemas/dealer-team';

/** What each role can do, as the team screen explains it. The database enforces the same. */
export const DEALER_ROLE_DESCRIPTIONS: Record<DealerRole, string> = {
  staff: 'Inventory, leads, test drives, offers and sales.',
  admin: 'Everything staff can do, plus the team and dealership settings.',
  owner: 'Everything, including who owns the dealership.',
};

/**
 * The same, for the kinds Carza has approved this business for. A shop's staff answer its messages
 * and set its prices; its listing and its shop page are for the owner and admins, like the team and
 * the settings.
 */
export function roleDescriptions(kinds: readonly BusinessKind[]): Record<DealerRole, string> {
  const dealer = kinds.includes('dealer');
  const service = kinds.includes('service');
  const parts = kinds.includes('parts');
  if (!service && !parts) return DEALER_ROLE_DESCRIPTIONS;
  const staff = [
    ...(dealer ? ['inventory, leads, test drives, offers and sales'] : []),
    ...(service ? [dealer ? 'messages to the service shop' : 'messages from members'] : []),
    ...(parts ? ['prices on parts'] : []),
  ];
  const last = staff.pop() ?? '';
  const does = staff.length ? `${staff.join(', ')}, and ${last}` : last;
  const manages = [
    ...(service ? [dealer ? 'the service listing' : 'the listing'] : []),
    ...(parts ? [dealer ? 'the parts shop page' : 'the shop page'] : []),
    `the team and ${dealer ? 'dealership settings' : 'settings'}`,
  ];
  return {
    staff: `${does.charAt(0).toUpperCase()}${does.slice(1)}.`,
    admin: `Everything staff can do, plus ${manages.join(', ')}.`,
    owner: dealer ? DEALER_ROLE_DESCRIPTIONS.owner : 'Everything, including who owns the business.',
  };
}

/** The roles someone can give: admins hand out staff and admin; only an owner makes an owner. */
export function assignableRoles(actor: DealerRole): DealerRole[] {
  if (actor === 'owner') return [...DEALER_ROLES];
  return actor === 'admin' ? ['staff', 'admin'] : [];
}

/** Whether `actor` can change or remove a member with role `target`. Nobody manages themselves here. */
export function canManageMember(actor: DealerRole, target: DealerRole, isSelf: boolean): boolean {
  if (isSelf) return false;
  return actor === 'owner' || (actor === 'admin' && target !== 'owner');
}

export type InvitationState = 'pending' | 'expired' | 'accepted';

export function invitationState(
  invitation: { acceptedAt: string | null; expiresAt: string },
  now: Date = new Date(),
): InvitationState {
  if (invitation.acceptedAt) return 'accepted';
  return new Date(invitation.expiresAt) <= now ? 'expired' : 'pending';
}

export const OPENING_DAY_LABELS: Record<OpeningDay, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

/** A week with every day closed: where the hours form starts. */
export const CLOSED_ALL_WEEK: OpeningHours = {
  mon: null,
  tue: null,
  wed: null,
  thu: null,
  fri: null,
  sat: null,
  sun: null,
};

/**
 * Opening hours as stored (days may be missing: they are closed), or null when there are none or
 * the value isn't one we understand.
 */
export function parseOpeningHours(value: unknown): OpeningHours | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const parsed = openingHoursSchema.safeParse({ ...CLOSED_ALL_WEEK, ...value });
  if (!parsed.success) return null;
  return OPENING_DAYS.some((day) => parsed.data[day]) ? parsed.data : null;
}

/** "09:00" → "9:00 AM", "18:30" → "6:30 PM". */
export function formatClock(time: string): string {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  const suffix = hour < 12 ? 'AM' : 'PM';
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

/** The week as rows to show: "Monday", "9:00 AM – 6:00 PM" or "Closed". */
export function openingHoursRows(hours: OpeningHours) {
  return OPENING_DAYS.map((day) => {
    const span = hours[day];
    return {
      day,
      label: OPENING_DAY_LABELS[day],
      text: span ? `${formatClock(span.open)} – ${formatClock(span.close)}` : 'Closed',
    };
  });
}

/** Which day it is, and what time, where the dealership is. */
function localNow(timeZone: string, now: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    day: get('weekday').toLowerCase().slice(0, 3) as OpeningDay,
    time: `${get('hour')}:${get('minute')}`,
  };
}

/**
 * Whether the dealership is open right now, by its own clock: "Open now · closes 6:00 PM",
 * "Closed now · opens 9:00 AM", or "Closed today".
 */
export function openStatus(
  hours: OpeningHours,
  timeZone: string,
  now: Date = new Date(),
): { open: boolean; today: OpeningDay; text: string } {
  const { day, time } = localNow(timeZone, now);
  const span = hours[day];
  if (!span) return { open: false, today: day, text: 'Closed today' };
  if (time < span.open)
    return { open: false, today: day, text: `Closed now · opens ${formatClock(span.open)}` };
  if (time < span.close)
    return { open: true, today: day, text: `Open now · closes ${formatClock(span.close)}` };
  return { open: false, today: day, text: 'Closed now' };
}
