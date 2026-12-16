import { formatPrice } from './format';

/** The four reference angles a collection vehicle's photos show it from. */
export const VEHICLE_ANGLES = ['front', 'side', 'rear', 'top'] as const;
export type VehicleAngle = (typeof VEHICLE_ANGLES)[number];

/** `long` labels the photo being shown, `short` the thumbnail that picks it. */
export const VEHICLE_ANGLE_LABELS: Record<VehicleAngle, { long: string; short: string }> = {
  front: { long: 'Front 3/4', short: 'Front' },
  side: { long: 'Side', short: 'Side' },
  rear: { long: 'Rear', short: 'Rear' },
  top: { long: 'Overhead', short: 'Top' },
};

export type VehiclePhotos = Record<VehicleAngle, string | null>;

/** The angles a vehicle has photos for, in viewing order. */
export const photoAngles = (photos: VehiclePhotos) => VEHICLE_ANGLES.filter((a) => photos[a]);

/**
 * A vehicle's 3D model: a binary glTF file (.glb) that Carza supplies and a Carza admin attaches to
 * one vehicle. A Creator doesn't upload one. The file is private: it is handed out by the app, to
 * someone who can see the vehicle, once Carza has approved the model.
 */
export const VEHICLE_MODEL = {
  bucket: 'vehicle-models',
  contentType: 'model/gltf-binary',
  maxBytes: 50 * 1024 * 1024,
} as const;

/** Attached and waiting, published, or taken back. Only an approved model is ever shown. */
export const VEHICLE_MODEL_STATUSES = ['pending', 'approved', 'withdrawn'] as const;
export type VehicleModelStatus = (typeof VEHICLE_MODEL_STATUSES)[number];
export const VEHICLE_MODEL_STATUS_LABELS: Record<VehicleModelStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Published',
  withdrawn: 'Withdrawn',
};

/**
 * A binary glTF file (.glb) starts with the four letters "glTF", version 2 and the file's length. Its
 * first chunk comes next and describes everything in the file, as JSON: that begins here.
 */
export const GLB_JSON_FROM = 20;

/** How long the JSON at the start of a .glb is, from the file's first 20 bytes. Null if it isn't one. */
export function glbJsonLength(head: Uint8Array) {
  if (head.length < GLB_JSON_FROM) return null;
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const isGlb = view.getUint32(0, true) === 0x46546c67 && view.getUint32(4, true) === 2;
  const length = view.getUint32(12, true);
  const isJson = view.getUint32(16, true) === 0x4e4f534a;
  return isGlb && isJson && length > 0 ? length : null;
}

/**
 * Whether a .glb of `size` bytes is laid out the plain way: its description, then nothing more or one
 * binary chunk that runs exactly to the end of the file. `head` is the file's first 20 bytes, `after`
 * the 8 bytes that follow the description (fewer when the file ends there). A file that was cut
 * short, has something added after it, or carries a second description (which the viewer would use
 * in place of the first, the one that gets checked) fails.
 */
export function glbIsWhole(head: Uint8Array, after: Uint8Array, size: number) {
  const jsonLength = glbJsonLength(head);
  if (jsonLength === null) return false;
  const saysItIs = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(8, true);
  const rest = size - GLB_JSON_FROM - jsonLength;
  if (saysItIs !== size || rest < 0) return false;
  if (rest === 0) return true;
  if (after.length < 8) return false;
  const next = new DataView(after.buffer, after.byteOffset, after.byteLength);
  // "BIN", and as long as everything that is left.
  return next.getUint32(4, true) === 0x004e4942 && next.getUint32(0, true) + 8 === rest;
}

// Ways of packing a model that the viewer can only unpack with a decoder, which it would fetch from
// another company's servers and run on Carza's pages.
const NEEDS_A_DECODER = [
  'KHR_draco_mesh_compression',
  'KHR_texture_basisu',
  'EXT_meshopt_compression',
  'KHR_meshopt_compression',
];

/**
 * Why Carza can't take a model, going by the JSON at the start of its .glb, or null when it can. A
 * model has to be plain: everything inside the one file, and nothing packed in a way that needs a
 * decoder. A file that points elsewhere would have every viewer's browser call a server that isn't
 * Carza's; and the viewer's own way of getting a decoder is to fetch one from another company
 * (Carza's pages tell it not to, so such a model would simply never open).
 */
export function glbProblem(json: unknown): string | null {
  if (!json || typeof json !== 'object') return 'That isn’t a .glb model file.';
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const { extensionsUsed, extensionsRequired, buffers, images, textures } = json as Record<
    string,
    unknown
  >;

  // Named for the whole file, or on a picture alone (the viewer unpacks that one without being told).
  const onTextures = list(textures).flatMap((texture) =>
    Object.keys((texture as { extensions?: object } | null)?.extensions ?? {}),
  );
  const packed = [...list(extensionsUsed), ...list(extensionsRequired), ...onTextures].some(
    (name) => typeof name === 'string' && NEEDS_A_DECODER.includes(name),
  );
  if (packed) {
    return 'That model is compressed (Draco, Basis or Meshopt), which Carza’s viewer has no decoder for. Export the .glb without that compression.';
  }
  const pointsOutside = [...list(buffers), ...list(images)].some((part) => {
    const uri = (part as { uri?: unknown } | null)?.uri;
    return typeof uri === 'string' && !uri.startsWith('data:');
  });
  if (pointsOutside) {
    return 'That model points to files outside itself. Export it as one .glb with everything inside.';
  }
  return null;
}

/**
 * How long a file may sit in the model store with no model pointing to it before it counts as left
 * behind. An admin uploads a file and attaches it a moment later: a sweep in between must not take it.
 */
export const SPARE_MODEL_AFTER_MS = 15 * 60 * 1000;

/**
 * The files in a Creator's folder of the model store that none of their vehicles' models uses and
 * that have been there a while: left by a vehicle that was deleted, or by an upload that was never
 * attached. `files` is the folder's listing, `inUse` the paths the Creator's models point to.
 */
export function spareModelFiles(
  ownerId: string,
  files: { name: string; created_at?: string | null }[],
  inUse: string[],
  now: number,
) {
  const kept = new Set(inUse);
  return (
    files
      // A file with no date to go by is left alone.
      .filter((file) => now - Date.parse(file.created_at ?? '') > SPARE_MODEL_AFTER_MS)
      .map((file) => `${ownerId}/${file.name}`)
      .filter((path) => !kept.has(path))
  );
}

/** Where a model's file is kept: the vehicle owner's folder, under the model's own id. */
export const vehicleModelPath = (ownerId: string, modelId: string) => `${ownerId}/${modelId}.glb`;

/** Where the app hands a model's file out. The route decides, for whoever asks, whether they get it. */
export const vehicleModelUrl = (modelId: string) => `/api/vehicle-models/${modelId}`;

/**
 * Makes written as two words, as people write them when they name a car. ("Range Rover" is Land
 * Rover's, but a name that starts with it reads as one.) Any other name starts with a one-word make.
 */
const TWO_WORD_MAKES = new Set([
  'alfa romeo',
  'aston martin',
  'austin healey',
  'de tomaso',
  'land rover',
  'mercedes amg',
  'mercedes benz',
  'range rover',
  'rolls royce',
]);

/**
 * A vehicle's name cut up for its title in the 3D view: the make on a line of its own, over the model
 * with its first word set apart from what follows ("Lamborghini", "Huracán", "EVO"). A vehicle is
 * named in its owner's own words, so this only cuts the name and never changes a letter of it. A
 * name that is one word, or nothing but a make, has no make to set apart. Nor has one that starts
 * with a number ("911 GT3", "2021 Porsche 911"): that is a model or a year.
 */
export function vehicleNameParts(name: string) {
  const words = name.trim().split(/\s+/);
  const makeWords = TWO_WORD_MAKES.has(words.slice(0, 2).join(' ').toLowerCase()) ? 2 : 1;
  const cut = words.length > makeWords && !/^\d/.test(words[0] ?? '') ? makeWords : 0;
  return {
    make: words.slice(0, cut).join(' '),
    model: words[cut] ?? '',
    rest: words.slice(cut + 1).join(' '),
  };
}

/** An owner-entered value in whole US dollars: "$4,500,000". */
export const formatCollectionValue = (dollars: number) => formatPrice(dollars * 100);

/** Counts and positions on profiles and collections are shown as two digits: "01", "12". */
export const twoDigits = (n: number) => String(n).padStart(2, '0');

/** "1 vehicle", "3 vehicles". */
export const countLabel = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
