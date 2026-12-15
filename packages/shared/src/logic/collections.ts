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

/** Whether a file is a binary glTF model, by how it starts: the four letters "glTF", then version 2. */
export const isGlb = (head: Uint8Array) =>
  head[0] === 0x67 && head[1] === 0x6c && head[2] === 0x54 && head[3] === 0x46 && head[4] === 2;

/** Where a model's file is kept: the vehicle owner's folder, under the model's own id. */
export const vehicleModelPath = (ownerId: string, modelId: string) => `${ownerId}/${modelId}.glb`;

/** Where the app hands a model's file out. The route decides, for whoever asks, whether they get it. */
export const vehicleModelUrl = (modelId: string) => `/api/vehicle-models/${modelId}`;

/** An owner-entered value in whole US dollars: "$4,500,000". */
export const formatCollectionValue = (dollars: number) => formatPrice(dollars * 100);

/** Counts and positions on profiles and collections are shown as two digits: "01", "12". */
export const twoDigits = (n: number) => String(n).padStart(2, '0');

/** "1 vehicle", "3 vehicles". */
export const countLabel = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
