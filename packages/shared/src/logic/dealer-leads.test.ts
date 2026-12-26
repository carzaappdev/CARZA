import { describe, expect, it } from 'vitest';
import { TEST_DRIVE_STATUSES } from '../constants/enums';
import {
  earliestTestDriveInput,
  formatTestDriveTime,
  testDriveDealerActions,
} from './dealer-leads';

describe('formatTestDriveTime', () => {
  it('shows the time where the dealership is, and names the zone', () => {
    // 21:30 UTC on Dec 12 is 3:30 PM in Chicago (CST) and 2:30 PM in Denver (MST).
    expect(formatTestDriveTime('2026-12-12T21:30:00Z', 'America/Chicago')).toBe(
      'Sat, Dec 12, 3:30 PM CST',
    );
    expect(formatTestDriveTime('2026-12-12T21:30:00Z', 'America/Denver')).toBe(
      'Sat, Dec 12, 2:30 PM MST',
    );
  });

  it('uses daylight time when it applies on that day', () => {
    expect(formatTestDriveTime('2026-07-04T15:00:00Z', 'America/Chicago')).toBe(
      'Sat, Jul 4, 10:00 AM CDT',
    );
  });
});

describe('testDriveDealerActions', () => {
  const now = new Date('2026-12-12T12:00:00Z');
  const past = '2026-12-12T11:00:00Z';
  const future = '2026-12-13T11:00:00Z';

  it('lets a request be answered, and a confirmed drive be moved or cancelled', () => {
    expect(testDriveDealerActions('requested', null, now)).toEqual({
      respond: true,
      reschedule: false,
      cancel: true,
      complete: false,
    });
    expect(testDriveDealerActions('confirmed', future, now)).toEqual({
      respond: false,
      reschedule: true,
      cancel: true,
      complete: false,
    });
  });

  it('offers "completed" only once the drive has started', () => {
    expect(testDriveDealerActions('confirmed', past, now).complete).toBe(true);
    expect(testDriveDealerActions('confirmed', future, now).complete).toBe(false);
  });

  it('offers nothing once it is over', () => {
    for (const status of TEST_DRIVE_STATUSES.filter((s) => s !== 'requested' && s !== 'confirmed'))
      expect(Object.values(testDriveDealerActions(status, past, now)).some(Boolean), status).toBe(
        false,
      );
  });
});

describe('earliestTestDriveInput', () => {
  it('is just over an hour from now, on the dealership’s clock', () => {
    const now = new Date('2026-12-12T21:30:00Z');
    expect(earliestTestDriveInput('America/Chicago', now)).toBe('2026-12-12T16:35');
    expect(earliestTestDriveInput('America/Los_Angeles', now)).toBe('2026-12-12T14:35');
  });
});
