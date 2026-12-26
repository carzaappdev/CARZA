import { describe, expect, it } from 'vitest';
import {
  messageDealerSchema,
  requestTestDriveSchema,
  rescheduleTestDriveSchema,
  respondTestDriveSchema,
} from './dealer-leads';

const id = '9fe93590-05ce-d3aa-e56c-40502412b4a3';

describe('messageDealerSchema', () => {
  it('needs a message', () => {
    expect(messageDealerSchema.safeParse({ listingId: id, body: '  ' }).success).toBe(false);
    expect(messageDealerSchema.parse({ listingId: id, body: ' Is it available? ' }).body).toBe(
      'Is it available?',
    );
    expect(messageDealerSchema.safeParse({ listingId: id, body: 'x'.repeat(4001) }).success).toBe(
      false,
    );
  });
});

describe('requestTestDriveSchema', () => {
  const ok = { listingId: id, times: ['2026-12-12T15:30'] };

  it('takes one to three different times', () => {
    expect(requestTestDriveSchema.safeParse(ok).success).toBe(true);
    expect(
      requestTestDriveSchema.safeParse({
        ...ok,
        times: ['2026-12-12T15:30', '2026-12-13T10:00', '2026-12-14T10:00'],
      }).success,
    ).toBe(true);
    for (const times of [
      [],
      ['2026-12-12T15:30', '2026-12-12T15:30'],
      ['2026-12-12T15:30', '2026-12-13T10:00', '2026-12-14T10:00', '2026-12-15T10:00'],
      ['tomorrow afternoon'],
      ['2026-12-12T15:30:00Z'],
    ])
      expect(
        requestTestDriveSchema.safeParse({ ...ok, times }).success,
        JSON.stringify(times),
      ).toBe(false);
  });
});

describe('respondTestDriveSchema', () => {
  it('needs a time to confirm, and none to decline', () => {
    expect(respondTestDriveSchema.safeParse({ requestId: id, decision: 'confirm' }).success).toBe(
      false,
    );
    expect(
      respondTestDriveSchema.safeParse({
        requestId: id,
        decision: 'confirm',
        time: '2026-12-12T15:30',
      }).success,
    ).toBe(true);
    expect(
      respondTestDriveSchema.parse({ requestId: id, decision: 'decline', note: ' Sold. ' }),
    ).toMatchObject({ decision: 'decline', note: 'Sold.' });
    expect(respondTestDriveSchema.safeParse({ requestId: id, decision: 'maybe' }).success).toBe(
      false,
    );
  });
});

describe('rescheduleTestDriveSchema', () => {
  it('needs the new time', () => {
    expect(rescheduleTestDriveSchema.safeParse({ requestId: id }).success).toBe(false);
    expect(
      rescheduleTestDriveSchema.safeParse({ requestId: id, time: '2026-12-13T09:00' }).success,
    ).toBe(true);
  });

  it('catches a year typed wrong, as an answer does', () => {
    const said = 'Choose a time within the next year.';
    const time = '2126-12-13T09:00';
    const move = rescheduleTestDriveSchema.safeParse({ requestId: id, time });
    expect(move.error?.issues[0]?.message).toBe(said);
    const answer = respondTestDriveSchema.safeParse({ requestId: id, decision: 'confirm', time });
    expect(answer.error?.issues[0]?.message).toBe(said);
  });
});
