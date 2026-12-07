import { formatPrice } from './format';

/** The four reference angles a collection vehicle is shown from until its 3D model exists. */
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

/** An owner-entered value in whole US dollars: "$4,500,000". */
export const formatCollectionValue = (dollars: number) => formatPrice(dollars * 100);

/** Counts and positions on profiles and collections are shown as two digits: "01", "12". */
export const twoDigits = (n: number) => String(n).padStart(2, '0');

/** "1 vehicle", "3 vehicles". */
export const countLabel = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;
