import { GRID_HEIGHT, GRID_WIDTH, TOTAL_CELLS, getCellAreaKm2, gridToLonLat } from "./maskCompression";
import { distanceTransform } from "./scoring";

const EPSILON = 1e-9;

/**
 * Area-weighted IoU (0-1 fraction) between two masks, integrated on the
 * sphere using exact 1° cell areas per row (getCellAreaKm2). Cheap — no
 * distance transform. Numerically agrees with
 * evaluatePrediction(a, b).iou / 100 by construction (same area-weighted
 * intersection-over-union definition).
 */
export function computeAreaWeightedIoU(a: Uint8Array, b: Uint8Array): number {
  let intersectionArea = 0;
  let unionArea = 0;

  for (let y = 0; y < GRID_HEIGHT; y++) {
    const cellArea = getCellAreaKm2(y);
    for (let x = 0; x < GRID_WIDTH; x++) {
      const idx = y * GRID_WIDTH + x;
      const av = a[idx] === 1;
      const bv = b[idx] === 1;
      if (av || bv) unionArea += cellArea;
      if (av && bv) intersectionArea += cellArea;
    }
  }

  return unionArea > 0 ? intersectionArea / unionArea : 0;
}

/**
 * Dilates a mask by `km`: every cell within `km` kilometers of any set cell
 * (via the geodesic Dijkstra distance transform in scoring.ts) is included.
 * The result always includes the original mask.
 */
export function dilateMask(mask: Uint8Array, km: number): Uint8Array {
  const distances = distanceTransform(mask);
  const result = new Uint8Array(TOTAL_CELLS);
  for (let i = 0; i < TOTAL_CELLS; i++) {
    result[i] = mask[i] === 1 || distances[i] <= km ? 1 : 0;
  }
  return result;
}

/**
 * Area-weighted centroid of a mask as the 3D unit-vector mean of its cell
 * centers (weighted by exact cell area), re-projected back to (lon, lat).
 * This is antimeridian-safe by construction: cells near +/-180 degrees are
 * close together in 3D space regardless of their longitude sign. Returns
 * null for an empty mask (or one whose weighted vector sum cancels exactly,
 * e.g. perfectly antipodal coverage).
 */
export function areaWeightedCentroid(mask: Uint8Array): [lon: number, lat: number] | null {
  let x = 0;
  let y = 0;
  let z = 0;
  let totalWeight = 0;

  for (let gy = 0; gy < GRID_HEIGHT; gy++) {
    const area = getCellAreaKm2(gy);
    for (let gx = 0; gx < GRID_WIDTH; gx++) {
      const idx = gy * GRID_WIDTH + gx;
      if (mask[idx] !== 1) continue;

      const [lon, lat] = gridToLonLat(gx, gy);
      const lonRad = (lon * Math.PI) / 180;
      const latRad = (lat * Math.PI) / 180;
      const cosLat = Math.cos(latRad);

      x += area * cosLat * Math.cos(lonRad);
      y += area * cosLat * Math.sin(lonRad);
      z += area * Math.sin(latRad);
      totalWeight += area;
    }
  }

  if (totalWeight === 0) return null;

  const norm = Math.sqrt(x * x + y * y + z * z);
  if (norm < EPSILON) return null;

  const lat = Math.asin(Math.min(1, Math.max(-1, z / norm))) * (180 / Math.PI);
  const lon = Math.atan2(y / norm, x / norm) * (180 / Math.PI);
  return [lon, lat];
}
