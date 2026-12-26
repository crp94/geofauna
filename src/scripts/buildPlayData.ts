/**
 * Turns curated-species.json into what the game loads at run time:
 *
 *  - src/data/species/{id}.json   one species per file, so a round loads only its own
 *  - src/data/species-index.json  the light list used by menus, the catalogue and the field guide
 *  - src/data/habitat-masks.json  where each habitat realm can be painted (never derived from an answer)
 *  - src/data/trips.json          themed trips
 *  - public/ranges/{id}.png       occurrence-derived extent images for species pages and link previews
 *
 * Needs src/data/env-grid.json and public/data/env-grid.bin (buildEnvGrid.py).
 * Offline and deterministic. Pass --no-images to skip the pictures.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import * as topojson from "topojson-client";
import { geoGraticule10, geoPath } from "d3-geo";
import { GRID_HEIGHT, GRID_WIDTH, TOTAL_CELLS, decodeRle, encodeRle, gridToLonLat, haversineDistanceKm, lonLatToGrid } from "../lib/maskCompression";
import { ENV_LAYERS, EnvLayerKey, HabitatBand, dequantise, envLayer, envPlane, habitatMatch, roundEnv } from "../lib/envGrid";
import { createRobinsonProjection } from "../lib/projection";
import { map as mapTokens, paper, ink, paint, accent } from "../lib/theme";
import { buildRealmMasks, dilate, intersect, maskArea, union } from "./lib/gridOps";
import { threatLabels } from "./speciesData/threatLabels";
import type { EdgeNote, HabitatRealm, PlaySpecies, Species, SpeciesSummary } from "../types/species";

const root = path.resolve(__dirname, "../..");
const dataDir = path.join(root, "src/data");
const readJson = (file: string) => JSON.parse(fs.readFileSync(file, "utf8"));

const catalog: Species[] = readJson(path.join(dataDir, "curated-species.json"));
const evidence: Record<string, { cellMaskRle: string }> = readJson(path.join(dataDir, "gbif-occurrence-evidence.json"));
const env = new Uint8Array(fs.readFileSync(path.join(root, "public/data/env-grid.bin")));

// --- Paintable realms ------------------------------------------------------
// A cell counts as land when the 1:110m land touches it OR any 1:10m coastline
// runs through it, so small islands are paintable for every species alike.
const topo110 = readJson(path.join(root, "node_modules/world-atlas/countries-110m.json"));
const realms = buildRealmMasks(topo110);
const coastline = new Uint8Array(TOTAL_CELLS);
{
  const topo10 = readJson(path.join(root, "node_modules/world-atlas/land-10m.json"));
  const mesh = topojson.mesh(topo10, topo10.objects.land) as unknown as { coordinates: Array<Array<[number, number]>> };
  for (const line of mesh.coordinates) {
    for (let i = 1; i < line.length; i++) {
      const [lon0, lat0] = line[i - 1];
      const [lon1, lat1] = line[i];
      // A segment that crosses 180° would otherwise be drawn the long way round the world.
      if (Math.abs(lon1 - lon0) > 180) continue;
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(lon1 - lon0), Math.abs(lat1 - lat0)) / 0.2));
      for (let s = 0; s <= steps; s++) {
        const [x, y] = lonLatToGrid(lon0 + ((lon1 - lon0) * s) / steps, lat0 + ((lat1 - lat0) * s) / steps);
        coastline[y * GRID_WIDTH + x] = 1;
      }
    }
  }
}
const land = union(realms.landTouch, coastline);
const coast = dilate(union(realms.coastal, coastline), 1);
const sea = union(realms.oceanTouch, coastline);
const masks = { land, coast, sea };
const paintableFor = (realm: HabitatRealm) => (realm === "Marine" ? sea : realm === "Coastal" ? coast : land);

// --- Habitat signature -----------------------------------------------------
const LAND_CLUES: EnvLayerKey[] = ["temperature", "precipitation", "elevation", "vegetation"];
const SEA_CLUES: EnvLayerKey[] = ["seaTemperature", "depth", "chlorophyll"];

function quantile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
}

function valuesIn(mask: Uint8Array, key: EnvLayerKey): number[] {
  const plane = envPlane(env, key);
  const out: number[] = [];
  for (let i = 0; i < TOTAL_CELLS; i++) if (mask[i] && plane[i]) out.push(plane[i]);
  return out.sort((a, b) => a - b);
}

function usesSea(species: Species, truth: Uint8Array): boolean {
  if (species.realm === "Marine") return true;
  if (species.realm !== "Coastal") return false;
  return valuesIn(truth, "seaTemperature").length >= valuesIn(truth, "vegetation").length;
}

function habitatBands(truth: Uint8Array, seaBased: boolean): HabitatBand[] {
  const cells = truth.reduce((a, b) => a + b, 0);
  const bands: HabitatBand[] = [];
  for (const key of seaBased ? SEA_CLUES : LAND_CLUES) {
    const values = valuesIn(truth, key);
    if (values.length < cells * 0.4) continue;
    let lo = quantile(values, 0.05);
    let hi = quantile(values, 0.95);
    // Tiny ranges would otherwise collapse to a single value.
    const pad = Math.max(0, 14 - (hi - lo)) / 2;
    lo = Math.max(1, Math.floor(lo - pad));
    hi = Math.min(255, Math.ceil(hi + pad));
    const meta = envLayer(key);
    bands.push({ key, q: [lo, hi], range: [roundEnv(key, dequantise(meta, lo)), roundEnv(key, dequantise(meta, hi))] });
  }
  return bands;
}

// --- Sightings -------------------------------------------------------------
function hash(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** Up to three well-separated cells that hold openly licensed GBIF records inside the playable extent. */
function pickSightings(id: string, truth: Uint8Array): Array<[number, number]> {
  const seen = decodeRle(evidence[id]?.cellMaskRle ?? "");
  const cells: number[] = [];
  for (let i = 0; i < TOTAL_CELLS; i++) if (seen[i] && truth[i]) cells.push(i);
  if (!cells.length) return [];
  const rangeCells = truth.reduce((a, b) => a + b, 0);
  const wanted = Math.min(cells.length, rangeCells <= 12 ? 1 : rangeCells <= 60 ? 2 : 3);
  const point = (i: number) => gridToLonLat(i % GRID_WIDTH, Math.floor(i / GRID_WIDTH));
  const picked = [cells[hash(id) % cells.length]];
  while (picked.length < wanted) {
    let best = cells[0];
    let bestDistance = -1;
    for (const cell of cells) {
      const [lon, lat] = point(cell);
      const nearest = Math.min(...picked.map((p) => haversineDistanceKm(lon, lat, ...point(p))));
      // Stay moderately spread: the two furthest outliers would trace the whole range.
      const value = Math.min(nearest, 2500) + (hash(id + cell) % 100);
      if (value > bestDistance) {
        bestDistance = value;
        best = cell;
      }
    }
    picked.push(best);
  }
  return picked.map(point);
}

// --- What changes at each edge --------------------------------------------
const spread = new Map<EnvLayerKey, number>();
for (const layer of ENV_LAYERS) {
  const values = valuesIn(layer.realm === "land" ? land : sea, layer.key);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  spread.set(layer.key, Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length));
}

const EDGE_GAP = 3; // compare the limit cell with the cell three steps further out
const wrapX = (x: number) => ((x % GRID_WIDTH) + GRID_WIDTH) % GRID_WIDTH;

function edgeNotes(species: Species, truth: Uint8Array, seaBased: boolean): EdgeNote[] {
  // Cut the globe at the widest empty band of longitudes, so ranges that cross
  // the antimeridian still have one western and one eastern limit.
  const used = new Uint8Array(GRID_WIDTH);
  for (let i = 0; i < TOTAL_CELLS; i++) if (truth[i]) used[i % GRID_WIDTH] = 1;
  let start = 0;
  let widest = 0;
  for (let x = 0; x < GRID_WIDTH; x++) {
    let gap = 0;
    while (gap < GRID_WIDTH && !used[wrapX(x + gap)]) gap++;
    if (gap > widest) {
      widest = gap;
      start = wrapX(x + gap);
    }
  }
  const at = (u: number, y: number) => y * GRID_WIDTH + wrapX(start + u);
  const pairs: Record<EdgeNote["side"], Array<[number, number]>> = { north: [], south: [], west: [], east: [] };
  for (let u = 0; u < GRID_WIDTH; u++) {
    const ys: number[] = [];
    for (let y = 0; y < GRID_HEIGHT; y++) if (truth[at(u, y)]) ys.push(y);
    if (!ys.length) continue;
    if (ys[0] - EDGE_GAP >= 0) pairs.north.push([at(u, ys[0]), at(u, ys[0] - EDGE_GAP)]);
    const last = ys[ys.length - 1];
    if (last + EDGE_GAP < GRID_HEIGHT) pairs.south.push([at(u, last), at(u, last + EDGE_GAP)]);
  }
  if (widest > EDGE_GAP) {
    for (let y = 0; y < GRID_HEIGHT; y++) {
      let first = -1;
      let last = -1;
      for (let u = 0; u < GRID_WIDTH; u++) {
        if (truth[at(u, y)]) {
          if (first < 0) first = u;
          last = u;
        }
      }
      if (first < 0) continue;
      pairs.west.push([at(first, y), at(first - EDGE_GAP, y)]);
      pairs.east.push([at(last, y), at(last + EDGE_GAP, y)]);
    }
  }

  // Centre-point land test: a cell that merely touches a coast is not a way across the sea.
  const habitable = species.realm === "Marine" ? realms.oceanTouch : species.realm === "Coastal" ? coast : realms.landCenter;
  const barrier: EdgeNote["kind"] = species.realm === "Marine" ? "land" : species.realm === "Coastal" ? "leavesCoast" : "sea";
  const layers = ENV_LAYERS.filter((l) => l.realm === (seaBased ? "sea" : "land"));
  const notes: EdgeNote[] = [];
  for (const side of ["north", "east", "south", "west"] as const) {
    const all = pairs[side];
    if (!all.length) continue;
    const open = all.filter(([, out]) => habitable[out]);
    if (open.length < all.length * 0.4) {
      notes.push({ side, kind: barrier });
      continue;
    }
    let best: EdgeNote = { side, kind: "none" };
    let bestEffect = 0.3; // at least 0.3 global standard deviations
    for (const layer of layers) {
      const plane = envPlane(env, layer.key);
      const valid = open.filter(([a, b]) => plane[a] && plane[b]);
      if (valid.length < Math.max(2, open.length * 0.5)) continue;
      const diffs = valid.map(([a, b]) => plane[b] - plane[a]).sort((a, b) => a - b);
      const shift = quantile(diffs, 0.5);
      const agree = diffs.filter((d) => Math.sign(d) === Math.sign(shift)).length / diffs.length;
      const effect = Math.abs(shift) / spread.get(layer.key)!;
      if (agree < 0.65 || effect <= bestEffect) continue;
      const inside = quantile(valid.map(([a]) => plane[a]).sort((a, b) => a - b), 0.5);
      const from = roundEnv(layer.key, dequantise(layer, inside));
      const to = roundEnv(layer.key, dequantise(layer, Math.min(255, Math.max(1, inside + shift))));
      if (from === to) continue;
      bestEffect = effect;
      best = { side, kind: "layer", layer: layer.key, from, to };
    }
    notes.push(best);
  }
  return notes;
}

// --- Write per-species files ----------------------------------------------
const speciesDir = path.join(dataDir, "species");
fs.mkdirSync(speciesDir, { recursive: true });
for (const file of fs.readdirSync(speciesDir)) {
  if (!catalog.some((s) => `${s.id}.json` === file)) fs.unlinkSync(path.join(speciesDir, file));
}

/** A few editorial cells fall in open sea. Nobody could paint them, so they are not part of the answer. */
function playableTruth(species: Species): Uint8Array {
  return intersect(decodeRle(species.range.rleMask), paintableFor(species.realm));
}

function trimmedRange(species: Species, truth: Uint8Array): PlaySpecies["range"] {
  const rleMask = encodeRle(truth);
  return rleMask === species.range.rleMask ? species.range : { ...species.range, rleMask, areaApproxKm2: Math.round(maskArea(truth)) };
}

function threatLabel(threat: string): { es: string; it: string } {
  const label = threatLabels[threat];
  if (!label) throw new Error(`threatLabels.ts has no entry for "${threat}"`);
  return label;
}

const index: SpeciesSummary[] = [];
const report: string[] = [];
const signature = new Map<string, HabitatBand[]>();
for (const species of catalog) {
  const truth = playableTruth(species);
  const cells = truth.reduce((a, b) => a + b, 0);
  const seaBased = usesSea(species, truth);
  const bands = habitatBands(truth, seaBased);
  signature.set(species.id, bands);
  const sightings = pickSightings(species.id, truth);
  const edges = edgeNotes(species, truth, seaBased);
  const paintable = paintableFor(species.realm);

  // These figures have no recorded source yet, so they are not shipped.
  const { populationHistory: _history, populationEstimate: _estimate, historicalContraction: _contraction, ...rest } = species;
  const keyThreats = species.keyThreats.map((t) => ({ ...t, label: { en: t.threat, ...threatLabel(t.threat) } }));
  const play: PlaySpecies = { ...rest, keyThreats, range: trimmedRange(species, truth), habitat: bands, sightings, edges };
  fs.writeFileSync(path.join(speciesDir, `${species.id}.json`), JSON.stringify(play) + "\n");
  index.push({
    id: species.id,
    commonName: species.commonName,
    scientificName: species.scientificName,
    taxonClass: species.taxonClass,
    order: species.order,
    realm: species.realm,
    difficulty: species.difficulty,
    iucnStatus: species.iucnStatus,
    image: { url: species.image.url, alt: species.image.alt },
  });

  const match = habitatMatch(env, bands, paintable);
  let hit = 0, matchCells = 0, unpaintable = 0;
  for (let i = 0; i < TOTAL_CELLS; i++) {
    matchCells += match[i];
    if (truth[i] && match[i]) hit++;
    if (truth[i] && !paintable[i]) unpaintable++;
  }
  report.push(
    `${species.id.padEnd(28)} cells ${String(cells).padStart(6)} unpaintable ${unpaintable} | habitat ${bands.length} bands, recall ${((hit / cells) * 100).toFixed(0)}%, ${(matchCells / cells).toFixed(1)}x range | sightings ${sightings.length} | ` +
      edges.map((e) => `${e.side[0]}:${e.kind === "layer" ? `${e.layer} ${e.from}>${e.to}` : e.kind}`).join(" ")
  );
}
fs.writeFileSync(path.join(dataDir, "species-index.json"), JSON.stringify(index) + "\n");
fs.writeFileSync(
  path.join(dataDir, "habitat-masks.json"),
  JSON.stringify({ land: encodeRle(masks.land), coast: encodeRle(masks.coast), sea: encodeRle(masks.sea) }) + "\n"
);

// --- Trips -----------------------------------------------------------------
const mid = (id: string, key: EnvLayerKey): number | null => {
  const truth = decodeRle(catalog.find((s) => s.id === id)!.range.rleMask);
  const values = valuesIn(truth, key);
  return values.length ? dequantise(envLayer(key), quantile(values, 0.5)) : null;
};
const onLand = catalog.filter((s) => s.realm === "Terrestrial" || s.realm === "Freshwater");
const ranked = (pool: Species[], key: EnvLayerKey, sign: 1 | -1, n = 8) =>
  pool
    .map((s) => ({ id: s.id, v: mid(s.id, key) }))
    .filter((s): s is { id: string; v: number } => s.v !== null)
    .sort((a, b) => sign * (b.v - a.v) || (a.id < b.id ? -1 : 1))
    .slice(0, n)
    .map((s) => s.id);
const trips = {
  openOcean: catalog.filter((s) => s.realm === "Marine").map((s) => s.id).slice(0, 12),
  highCountry: ranked(onLand, "elevation", 1),
  coldLands: ranked(onLand, "temperature", -1),
  dryLands: ranked(onLand, "precipitation", -1),
  rainforests: ranked(onLand, "precipitation", 1),
  islands: [
    "kakapo", "kea", "north-island-brown-kiwi", "tuatara", "komodo-dragon", "marine-iguana", "galapagos-giant-tortoise",
    "ring-tailed-lemur", "aye-aye", "fossa", "panther-chameleon", "tasmanian-devil", "bornean-orangutan",
  ].filter((id) => catalog.some((s) => s.id === id)),
  onTheBrink: catalog.filter((s) => s.iucnStatus === "CR").map((s) => s.id),
};
fs.writeFileSync(path.join(dataDir, "trips.json"), JSON.stringify(trips, null, 1) + "\n");
for (const [name, ids] of Object.entries(trips)) report.push(`trip ${name}: ${ids.join(", ")}`);

fs.writeFileSync(path.join(root, "reports/play-data.txt"), report.join("\n") + "\n");
console.log(report.join("\n"));

// --- Extent pictures -------------------------------------------------------
async function buildImages() {
  const outDir = path.join(root, "public/ranges");
  fs.mkdirSync(outDir, { recursive: true });
  const W = 1200;
  const H = 630;
  const { projection } = createRobinsonProjection(W, H - 40);
  const draw = geoPath(projection).digits(1);
  const landPath = draw(topojson.feature(topo110, topo110.objects.land) as never);
  const sphere = draw({ type: "Sphere" } as never);
  const graticule = draw(geoGraticule10());
  const jobs = catalog.map((species) => async () => {
    const truth = playableTruth(species);
    let cellsPath = "";
    let count = 0;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < TOTAL_CELLS; i++) {
      if (!truth[i]) continue;
      count++;
      const [lon, lat] = gridToLonLat(i % GRID_WIDTH, Math.floor(i / GRID_WIDTH));
      const corner = (dx: number, dy: number) => projection([Math.max(-179.99, Math.min(179.99, lon + dx)), lat + dy])!.map((v) => v.toFixed(1)).join(",");
      cellsPath += `M${corner(-0.55, 0.55)}L${corner(0.55, 0.55)}L${corner(0.55, -0.55)}L${corner(-0.55, -0.55)}Z`;
      pts.push(projection([lon, lat]) as [number, number]);
    }
    let ring = "";
    if (count <= 80) {
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const r = Math.max(26, Math.hypot(Math.max(...xs) - cx, Math.max(...ys) - cy) + 16);
      if (r < 140) ring = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${paint.missedInk}" stroke-width="3"/>`;
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="${paper.base}"/>
<path d="${sphere}" fill="${mapTokens.ocean}" stroke="${mapTokens.oceanEdge}" stroke-width="1.5"/><path d="${graticule}" fill="none" stroke="${ink[500]}" stroke-opacity=".16"/>
<path d="${landPath}" fill="${mapTokens.land}" stroke="${mapTokens.coast}" stroke-width=".8"/><path d="${cellsPath}" fill="${paint.missedInk}" fill-opacity=".85"/>${ring}
<text x="28" y="${H - 18}" font-family="Georgia, serif" font-size="26" font-style="italic" fill="${ink[900]}">${species.scientificName}</text>
<text x="${W - 28}" y="${H - 18}" text-anchor="end" font-family="Georgia, serif" font-size="24" font-weight="600" fill="${accent.ink}">GeoFauna</text></svg>`;
    await sharp(Buffer.from(svg)).png({ palette: true, colours: 32, effort: 7 }).toFile(path.join(outDir, `${species.id}.png`));
  });
  await Promise.all(Array.from({ length: 4 }, async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await job(); }));
}
if (!process.argv.includes("--no-images")) void buildImages();
