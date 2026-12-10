import { describe, expect, it } from 'vitest';
import { LIMITS } from '../constants/limits';
import { createReelSchema, reelFileProblem } from './reel';

const mb = 1024 * 1024;
const gb = 1024 * mb;

describe('reelFileProblem', () => {
  it('accepts what a phone records: MP4, MOV and WebM, up to 3 minutes and 1 GB', () => {
    expect(reelFileProblem({ type: 'video/mp4', size: 20 * mb }, 30)).toBeNull();
    expect(reelFileProblem({ type: 'video/webm', size: mb }, 3)).toBeNull();
    // A minute of 4K from an iPhone, and a three-minute clip: both were refused at 50 MB and 60 seconds.
    expect(reelFileProblem({ type: 'video/quicktime', size: 350 * mb }, 60.2)).toBeNull();
    expect(reelFileProblem({ type: 'video/mp4', size: gb }, 180.3)).toBeNull();
  });

  it('rejects other formats, files over 1 GB, clips over 3 minutes and unreadable durations', () => {
    expect(reelFileProblem({ type: 'video/x-msvideo', size: mb }, 10)).toMatch(/MP4/);
    expect(reelFileProblem({ type: 'video/mp4', size: gb + 1 }, 10)).toMatch(/1 GB/);
    expect(reelFileProblem({ type: 'video/mp4', size: mb }, 181)).toMatch(/3 minutes/);
    expect(reelFileProblem({ type: 'video/mp4', size: mb }, Number.NaN)).toMatch(/read/);
  });

  it('says the limits it enforces', () => {
    expect(LIMITS.reelMaxBytes).toBe(gb);
    expect(LIMITS.reelMaxSeconds).toBe(180);
  });
});

describe('createReelSchema', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const reel = (durationSeconds: number) => ({
    videoPath: `${id}/${id}.mp4`,
    posterPath: `${id}/${id}.jpg`,
    width: 1080,
    height: 1920,
    durationSeconds,
    caption: '',
  });

  it('takes a reel of up to 3 minutes', () => {
    expect(createReelSchema.safeParse(reel(179.9)).success).toBe(true);
    const long = createReelSchema.safeParse(reel(240));
    expect(long.success ? '' : long.error.issues[0]?.message).toBe('Reels can be up to 3 minutes.');
  });
});
