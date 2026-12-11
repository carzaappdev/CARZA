import type { LeadStatus, TestDriveStatus } from '../constants/enums';
import { isoToZonedInput, timeZoneAbbr } from './event-time';

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'New',
  in_progress: 'In progress',
  won: 'Won',
  lost: 'Lost',
};

export const TEST_DRIVE_STATUS_LABELS: Record<TestDriveStatus, string> = {
  requested: 'Requested',
  confirmed: 'Confirmed',
  declined: 'Declined',
  cancelled: 'Cancelled',
  completed: 'Completed',
};

/**
 * A test-drive time as both sides should read it: in the dealership's own time zone, with the zone
 * named, so "3:30 PM" can't mean two different moments. "Sat, Dec 12, 3:30 PM CST".
 */
export function formatTestDriveTime(iso: string, timeZone: string) {
  const at = new Date(iso);
  const when = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(at);
  return `${when} ${timeZoneAbbr(timeZone, at)}`;
}

/** What the dealer can do with a test drive in this state. Mirrors the database functions. */
export function testDriveDealerActions(
  status: TestDriveStatus,
  confirmedTime: string | null,
  now: Date = new Date(),
) {
  return {
    respond: status === 'requested',
    reschedule: status === 'confirmed',
    cancel: status === 'requested' || status === 'confirmed',
    // Only once it has started (complete_test_drive refuses earlier).
    complete: status === 'confirmed' && confirmedTime !== null && new Date(confirmedTime) <= now,
  };
}

/**
 * The earliest time a buyer can ask for, as a datetime-local value in the dealership's zone: a little
 * over an hour from now (the database insists on an hour's notice).
 */
export function earliestTestDriveInput(timeZone: string, now: Date = new Date()) {
  return isoToZonedInput(new Date(now.getTime() + 65 * 60_000).toISOString(), timeZone);
}
