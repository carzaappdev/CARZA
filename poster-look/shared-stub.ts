// For the look on the simulated iPhone only: the two things video.ts takes from @carza/shared.
export const LIMITS = { videoMimeTypes: ['video/mp4', 'video/quicktime', 'video/webm'] as string[] };
export const reelFileProblem = (file: { type: string }, seconds: number) =>
  LIMITS.videoMimeTypes.includes(file.type) && seconds > 0 ? null : 'not a reel';
