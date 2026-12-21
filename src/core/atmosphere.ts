import { RegionId } from './types';
import { WATER_LEVEL } from './worldData';

export type TerrainSurface = 'grass' | 'water' | 'stone' | 'sand' | 'crystal';

export interface RoadSegment {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
}

export const WORLD_ROAD_SEGMENTS: readonly RoadSegment[] = [
  { ax: 0, az: -58, bx: -115, bz: -135 }, // Crossroads to Whispering Grove
  { ax: -115, az: -135, bx: -165, bz: 48 }, // Grove to Stillwater Lake
  { ax: 0, az: -58, bx: -162, bz: 50 }, // Crossroads to Stillwater Lake
  { ax: 0, az: -58, bx: 136, bz: -166 }, // Crossroads to Rain Hollow
  { ax: 0, az: -58, bx: -104, bz: 218 }, // Crossroads to Ember Peaks
  { ax: 0, az: -58, bx: 196, bz: 114 }, // Crossroads to Crystal Spires
  { ax: 0, az: -58, bx: 0, bz: 14 }, // Grand South Bridge into Sound Core
  { ax: 196, az: 114, bx: 326, bz: -46 }, // East road to Amber Dunes
  { ax: 0, az: 20, bx: 116, bz: 328 }, // North Starlight road to Astral Observatory
];

/**
 * Returns 0..1 proximity weight for ancient stone/sandstone footpaths across the world.
 */
export function getRoadProximity(x: number, z: number, halfWidth: number = 5.5): number {
  let maxRoad = 0;
  for (const seg of WORLD_ROAD_SEGMENTS) {
    const abx = seg.bx - seg.ax;
    const abz = seg.bz - seg.az;
    const lenSq = abx * abx + abz * abz;
    const t = Math.max(0, Math.min(1, ((x - seg.ax) * abx + (z - seg.az) * abz) / lenSq));
    const px = seg.ax + abx * t;
    const pz = seg.az + abz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < halfWidth) {
      maxRoad = Math.max(maxRoad, 1 - d / halfWidth);
    }
  }
  return maxRoad;
}

/**
 * Determines acoustic surface material for terrain-aware footsteps and dust/ripple VFX.
 */
export function getTerrainSurface(
  x: number,
  z: number,
  y: number,
  regionId: RegionId
): TerrainSurface {
  if (y <= WATER_LEVEL + 0.22) {
    return 'water';
  }
  if (regionId === 'amber_dunes') {
    return 'sand';
  }
  if (getRoadProximity(x, z, 4.8) > 0.22) {
    return 'stone';
  }
  if (regionId === 'crystal_spires' || regionId === 'astral_observatory') {
    return 'crystal';
  }
  if (regionId === 'ember_peaks' || regionId === 'rain_hollow' || regionId === 'sound_core') {
    return 'stone';
  }
  return 'grass';
}

export interface CelestialState {
  sunAngle: number;
  sunElevation: number; // -1..1
  day01: number; // 0..1
  twilight01: number; // 0..1
  night01: number; // 0..1
  sunDir: { x: number; y: number; z: number };
  moonDir: { x: number; y: number; z: number };
  periodLabel: string;
}

/**
 * Computes sun/moon orientation and smooth day/twilight/night weights from normalized timeOfDay (0..1).
 * 0.25 = sunrise, 0.50 = noon, 0.75 = sunset, 0.0 / 1.0 = midnight.
 */
export function computeCelestialState(timeOfDay: number): CelestialState {
  const norm = ((timeOfDay % 1) + 1) % 1;
  const sunAngle = (norm - 0.25) * Math.PI * 2;
  const sunElevation = Math.sin(sunAngle);
  const cosA = Math.cos(sunAngle);

  const day01 = Math.max(0, Math.min(1, (sunElevation + 0.22) / 1.12));
  const twilight01 = Math.max(0, 1 - Math.min(1, Math.abs(sunElevation - 0.04) * 2.5));
  const night01 = Math.max(0, Math.min(1, 1 - day01));

  // Normalize sun direction on a gently inclined celestial arc
  const sx = cosA * 0.88;
  const sy = sunElevation;
  const sz = -0.47;
  const sLen = Math.hypot(sx, sy, sz) || 1;

  let periodLabel = 'Sunlit Day';
  if (norm < 0.21 || norm >= 0.83) {
    periodLabel = 'Starlit Night';
  } else if (norm < 0.34) {
    periodLabel = 'Golden Dawn';
  } else if (norm < 0.67) {
    periodLabel = 'Sunlit Day';
  } else {
    periodLabel = 'Amber Dusk';
  }

  return {
    sunAngle,
    sunElevation,
    day01,
    twilight01,
    night01,
    sunDir: { x: sx / sLen, y: sy / sLen, z: sz / sLen },
    moonDir: { x: -sx / sLen, y: -sy / sLen, z: -sz / sLen },
    periodLabel,
  };
}

export interface TimeOfDayPreset {
  readonly label: string;
  readonly timeOfDay: number;
}

export const TIME_OF_DAY_PRESETS: readonly TimeOfDayPreset[] = [
  { label: 'Golden Dawn', timeOfDay: 0.28 },
  { label: 'Sunlit Day', timeOfDay: 0.48 },
  { label: 'Amber Dusk', timeOfDay: 0.73 },
  { label: 'Starlit Night', timeOfDay: 0.94 },
];

export function getNextTimeOfDayPreset(currentTimeOfDay: number): TimeOfDayPreset {
  const norm = ((currentTimeOfDay % 1) + 1) % 1;
  for (const preset of TIME_OF_DAY_PRESETS) {
    if (preset.timeOfDay > norm + 0.04) {
      return preset;
    }
  }
  return TIME_OF_DAY_PRESETS[0];
}

export interface CompassTargetInput {
  readonly id: string;
  readonly label: string;
  readonly kind: 'focus' | 'shrine' | 'landmark' | 'silence';
  readonly x: number;
  readonly z: number;
  readonly color: string;
}

export interface ProjectedCompassMarker {
  readonly id: string;
  readonly label: string;
  readonly kind: CompassTargetInput['kind'];
  readonly color: string;
  readonly offsetNorm: number; // -1 (left edge) .. 0 (center) .. +1 (right edge)
  readonly distanceMeters: number;
}

/**
 * Wraps an angle in radians into (-PI, PI].
 */
export function wrapAngleRad(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Projects world targets onto a horizontal horizon compass strip relative to the camera look direction.
 * Forward camera direction matches PlayerController: (-sin(cameraYaw), -cos(cameraYaw)).
 */
export function computeCompassMarkers(
  playerX: number,
  playerZ: number,
  cameraYaw: number,
  targets: readonly CompassTargetInput[],
  fovHalfRad: number = Math.PI * 0.42
): ProjectedCompassMarker[] {
  const forwardX = -Math.sin(cameraYaw);
  const forwardZ = -Math.cos(cameraYaw);
  const rightX = Math.cos(cameraYaw);
  const rightZ = -Math.sin(cameraYaw);

  const out: ProjectedCompassMarker[] = [];
  for (const t of targets) {
    const dx = t.x - playerX;
    const dz = t.z - playerZ;
    const dist = Math.hypot(dx, dz);
    if (dist < 2.5) continue;

    const fwdDot = (dx * forwardX + dz * forwardZ) / dist;
    const rightDot = (dx * rightX + dz * rightZ) / dist;
    const relAngle = Math.atan2(rightDot, fwdDot); // 0 = straight ahead, + = right, - = left

    if (Math.abs(relAngle) <= fovHalfRad) {
      out.push({
        id: t.id,
        label: t.label,
        kind: t.kind,
        color: t.color,
        offsetNorm: relAngle / fovHalfRad,
        distanceMeters: Math.round(dist),
      });
    }
  }
  return out;
}

/**
 * Returns the camera's forward heading angle in degrees (0 = North/-Z, 90 = East/+X, 180 = South/+Z, 270 = West/-X).
 */
export function getCameraHeadingDegrees(cameraYaw: number): number {
  const forwardX = -Math.sin(cameraYaw);
  const forwardZ = -Math.cos(cameraYaw);
  // North is -Z, East is +X
  const rad = Math.atan2(forwardX, -forwardZ);
  return ((rad * 180) / Math.PI + 360) % 360;
}
