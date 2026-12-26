import assert from "node:assert/strict";
import {
  computeAreaWeightedIoU,
  dilateMask,
  areaWeightedCentroid,
} from "../lib/maskMath";
import { evaluatePrediction } from "../lib/scoring";
import {
  GRID_WIDTH,
  TOTAL_CELLS,
  lonLatToGrid,
  gridToLonLat,
} from "../lib/maskCompression";

// Deterministic seeded LCG (Numerical Recipes constants) — no Math.random,
// so fuzz failures reproduce exactly across runs.
function makeLcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function maskFromCells(cells: Array<[number, number]>): Uint8Array {
  const mask = new Uint8Array(TOTAL_CELLS);
  for (const [x, y] of cells) mask[y * GRID_WIDTH + x] = 1;
  return mask;
}

function countOnes(mask: Uint8Array): number {
  let count = 0;
  for (let i = 0; i < mask.length; i += 1) count += mask[i];
  return count;
}

// --- computeAreaWeightedIoU agrees with evaluatePrediction().iou/100 ---
const iouCases: Array<[Uint8Array, Uint8Array]> = [
  [
    maskFromCells([[10, 10], [11, 10], [12, 10]]),
    maskFromCells([[10, 10], [11, 10], [12, 10]]),
  ], // identical masks
  [
    maskFromCells([[10, 10], [11, 10], [12, 10]]),
    maskFromCells([[11, 10], [12, 10], [13, 10]]),
  ], // partial overlap
  [maskFromCells([[10, 10]]), maskFromCells([[50, 50]])], // disjoint masks
];
for (const [a, b] of iouCases) {
  const direct = computeAreaWeightedIoU(a, b);
  const viaEval = evaluatePrediction(a, b).iou / 100;
  assert.ok(
    Math.abs(direct - viaEval) < 1e-6,
    `computeAreaWeightedIoU must match evaluatePrediction IoU (${direct} vs ${viaEval})`
  );
}

// --- dilateMask ---
const [equatorX, equatorY] = lonLatToGrid(0.5, -0.5); // near-equatorial cell
const singleCell = maskFromCells([[equatorX, equatorY]]);
const dilated150 = dilateMask(singleCell, 150);

for (let i = 0; i < TOTAL_CELLS; i += 1) {
  assert.ok(
    !(singleCell[i] === 1 && dilated150[i] !== 1),
    "dilateMask result must be a superset of the original mask"
  );
}

const neighborOffsets: Array<[number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
for (const [dx, dy] of neighborOffsets) {
  const nx = (equatorX + dx + GRID_WIDTH) % GRID_WIDTH;
  const ny = equatorY + dy;
  assert.equal(
    dilated150[ny * GRID_WIDTH + nx],
    1,
    `equatorial 150km dilation must cover the 4-neighbor at (${nx},${ny}), ~111km away`
  );
}

const dilated50 = dilateMask(singleCell, 50);
const dilated300 = dilateMask(singleCell, 300);
assert.ok(
  countOnes(dilated50) <= countOnes(dilated150),
  "dilateMask must grow monotonically with km (50 <= 150)"
);
assert.ok(
  countOnes(dilated150) <= countOnes(dilated300),
  "dilateMask must grow monotonically with km (150 <= 300)"
);
assert.ok(countOnes(dilated50) >= 1, "dilateMask at any km must still include the seed cell");

// --- areaWeightedCentroid ---
const emptyCentroid = areaWeightedCentroid(new Uint8Array(TOTAL_CELLS));
assert.equal(emptyCentroid, null, "an empty mask must produce a null centroid");

const [cellX, cellY] = lonLatToGrid(12.4, 45.6);
const singleCentroidMask = maskFromCells([[cellX, cellY]]);
const centroid = areaWeightedCentroid(singleCentroidMask);
assert.ok(centroid !== null, "a non-empty mask must produce a centroid");
if (centroid) {
  const [expectedLon, expectedLat] = gridToLonLat(cellX, cellY);
  assert.ok(
    Math.abs(centroid[0] - expectedLon) < 1e-6,
    `single-cell centroid lon must equal the cell center (${centroid[0]} vs ${expectedLon})`
  );
  assert.ok(
    Math.abs(centroid[1] - expectedLat) < 1e-6,
    `single-cell centroid lat must equal the cell center (${centroid[1]} vs ${expectedLat})`
  );
}

// Antimeridian straddle: cells at lon ~179.5 and ~-179.5, same latitude.
// A naive longitude average would collapse toward 0; the 3D unit-vector mean
// must instead stay near +/-180.
const [xEast, yLat] = lonLatToGrid(179.5, 0.5);
const [xWest] = lonLatToGrid(-179.5, 0.5);
const antimeridianMask = maskFromCells([
  [xEast, yLat],
  [xWest, yLat],
]);
const antimeridianCentroid = areaWeightedCentroid(antimeridianMask);
assert.ok(antimeridianCentroid !== null, "an antimeridian-straddling mask must produce a centroid");
if (antimeridianCentroid) {
  const [amLon] = antimeridianCentroid;
  assert.ok(
    Math.abs(amLon) > 90,
    `antimeridian-straddling centroid must not collapse toward lon 0 (got ${amLon})`
  );
  assert.ok(
    Math.abs(Math.abs(amLon) - 180) < 1,
    `antimeridian-straddling centroid lon must be close to +/-180 (got ${amLon})`
  );
}

console.log("Mask-math checks passed.");
