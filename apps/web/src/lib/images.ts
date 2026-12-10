/**
 * Longest edge we upload: 2560 px (the owner's call, 2026-12-10; 1600 before, which looked soft once a
 * photo was opened full screen or zoomed into). About 1 MB a photo. Pages show photos through
 * next/image, which serves each screen a size that fits it, so feeds don't get heavier.
 */
const MAX_EDGE = 2560;

export type PreparedImage = {
  blob: Blob;
  contentType: 'image/webp' | 'image/jpeg';
  width: number;
  height: number;
  previewUrl: string;
};

const encode = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encode failed'))), type, quality),
  );

/**
 * Encodes a canvas as WebP where the browser can, else JPEG. Safari and every iPhone browser can't
 * encode WebP and silently hand back a PNG, many times larger, so we check what came back.
 */
export async function encodeCanvas(canvas: HTMLCanvasElement, quality = 0.82) {
  let blob = await encode(canvas, 'image/webp', quality);
  if (blob.type !== 'image/webp') blob = await encode(canvas, 'image/jpeg', quality + 0.03);
  const contentType: PreparedImage['contentType'] =
    blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
  return { blob, contentType };
}

/**
 * Resizes a picked photo to at most `maxEdge` on the long edge and re-encodes it in the browser
 * (canvas, no library) with `encodeCanvas`. Strips metadata such as GPS location as a side effect.
 */
export async function prepareImage(file: File, maxEdge = MAX_EDGE): Promise<PreparedImage> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const { blob, contentType } = await encodeCanvas(canvas);
  // Free the canvas memory now; iOS caps the total and several big canvases can fail.
  canvas.width = canvas.height = 0;
  return { blob, contentType, width, height, previewUrl: URL.createObjectURL(blob) };
}
