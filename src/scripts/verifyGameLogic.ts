import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { evaluatePrediction } from "../lib/scoring";
import { GRID_WIDTH, TOTAL_CELLS, decodeRle, encodeRle, lonLatToGrid, paintGeodesicCircle } from "../lib/maskCompression";
import { dilateMask } from "../lib/maskMath";
import { DAILY_ERAS, dailySpeciesId, dayNumberFor } from "../lib/dailySchedule";
import { bestSurvey, expeditionResult, isComplete, surveyFeedback, surveyPoints } from "../lib/survey";
import { recordGameResult, getStoredStats, liveStreak, getFieldGuide, upgradeStats, getDefaultStats } from "../lib/storage";
import type { PlaySpecies, SpeciesSummary } from "../types/species";

const exactRange = new Uint8Array(TOTAL_CELLS);
for (let i = 0; i < 100; i += 1) exactRange[i] = 1;

const perfect = evaluatePrediction(exactRange, exactRange);
assert.equal(perfect.score, 1000, "an exact range must earn the full score");
assert.equal(perfect.grade, "S", "an exact range must earn S");

const empty = evaluatePrediction(new Uint8Array(TOTAL_CELLS), exactRange);
assert.equal(empty.score, 0, "an empty prediction must not score");
assert.equal(empty.grade, "D", "an empty prediction must receive D");

const halfRange = new Uint8Array(TOTAL_CELLS);
for (let i = 0; i < 50; i += 1) halfRange[i] = 1;
const half = evaluatePrediction(halfRange, exactRange);
assert.ok(half.score > empty.score && half.score < perfect.score, "partial overlap must score between empty and exact");

const adjacentRange = new Uint8Array(TOTAL_CELLS);
for (let i = 0; i < 100; i += 1) adjacentRange[i + 360] = 1;
const adjacent = evaluatePrediction(adjacentRange, exactRange);
assert.ok(adjacent.iou === 0 && adjacent.score < 350, "a nearby zero-overlap guess must remain below C");
assert.ok(adjacent.meanMissDistanceKm > 0, "near-miss feedback must report a positive distance");
assert.ok(half.score > adjacent.score, "direct overlap must outrank an equally sized adjacent guess");

const readJson = (file: string) => JSON.parse(fs.readFileSync(path.resolve(__dirname, "../data", file), "utf8"));
const index: SpeciesSummary[] = readJson("species-index.json");
const load = (id: string): PlaySpecies => readJson(`species/${id}.json`);

// --- Brush: strokes cross the 180° line and close over the poles ---
{
  const mask = new Uint8Array(TOTAL_CELLS);
  paintGeodesicCircle(mask, 179.5, 0, 1000, 1);
  let east = 0, west = 0;
  mask.forEach((v, i) => { if (v) i % GRID_WIDTH >= 180 ? east++ : west++; });
  assert.ok(west > 0.7 * east && west < 1.3 * east, `a dab on the 180° line must paint both sides (${east} / ${west})`);
  const polar = new Uint8Array(TOTAL_CELLS);
  paintGeodesicCircle(polar, 10, 88, 450, 1);
  assert.equal(polar.slice(0, 360).every((v) => v === 1), true, "a dab at the pole must fill the polar row");
}

// --- Daily schedule: frozen. These ids were live; they must never change. ---
{
  assert.equal(dayNumberFor("2026-01-01"), 1);
  assert.equal(dayNumberFor("2027-01-01"), 366, "the daily number carries on over new year");
  assert.equal(dailySpeciesId(236), "richmond-birdwing");
  assert.equal(dailySpeciesId(360), "greater-flamingo");
  let hash = 2166136261;
  for (let day = 1; day <= 1000; day++) for (const c of dailySpeciesId(day)) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  assert.equal(hash >>> 0, 571657581, "the schedule for days 1-1000 changed: append an era instead of editing one");
  const longer = [...DAILY_ERAS, { fromDay: 401, roster: [...DAILY_ERAS[0].roster, "new-species"] }];
  for (let day = 1; day <= 400; day++) assert.equal(dailySpeciesId(day, longer), dailySpeciesId(day), "a new era must not touch earlier days");
  const ids = new Set(index.map((s) => s.id));
  for (const era of DAILY_ERAS) for (const id of era.roster) assert.ok(ids.has(id), `${id} is on the schedule but not in the catalogue`);
}

// --- Every species: playable, winnable, and not winnable by carpet-painting ---
{
  const masks = readJson("habitat-masks.json") as Record<"land" | "coast" | "sea", string>;
  // Coastlines that cross 180° must not leave a stripe around the globe: these points are deep inland or mid-ocean.
  const cellAt = (lon: number, lat: number) => Math.floor(90 - lat) * 360 + Math.floor(lon + 180);
  for (const [lon, lat] of [[-55, -15.5], [25, -16.5], [100, 65.5]]) assert.equal(decodeRle(masks.coast)[cellAt(lon, lat)], 0, `${lon},${lat} is not coast`);
  for (const [lon, lat] of [[-20, -16.5], [80, -16.5]]) assert.equal(decodeRle(masks.land)[cellAt(lon, lat)], 0, `${lon},${lat} is not land`);
  // Zoo, museum and escaped-pet records must stay out of the playable ranges (speciesRangeOverrides.ts).
  const notWild: Array<[string, number, number]> = [
    ["wild-yak", 2.5, 51.5], ["giant-panda", 13.5, 52.5], ["okapi", -117.5, 32.5], ["fossa", 7.5, 51.5], ["red-panda", -122.5, 47.5],
    ["snow-leopard", -106.5, 35.5], ["panther-chameleon", -81.5, 27.5], ["gray-wolf", 136.5, -28.5],
  ];
  const rangeOf = (id: string) => decodeRle(readJson(`species/${id}.json`).range.rleMask);
  for (const [id, lon, lat] of notWild) assert.equal(rangeOf(id)[cellAt(lon, lat)], 0, `${id} is not wild at ${lon},${lat}`);
  assert.equal(rangeOf("gray-wolf")[cellAt(23.5, 46.5)], 1, "gray wolves live in the Carpathians");
  const paintable = { Terrestrial: decodeRle(masks.land), Freshwater: decodeRle(masks.land), Coastal: decodeRle(masks.coast), Marine: decodeRle(masks.sea) };
  const world = new Uint8Array(TOTAL_CELLS).fill(1);
  for (const { id } of index) {
    const species = load(id);
    const truth = decodeRle(species.range.rleMask);
    assert.ok(truth.some((v, i) => v && paintable[species.realm][i]) && truth.every((v, i) => !v || paintable[species.realm][i]), `${id}: part of the range cannot be painted`);
    assert.ok(evaluatePrediction(world, truth).score < 350, `${id}: painting the whole world must stay a D`);
    const near = evaluatePrediction(dilateMask(truth, 120), truth);
    assert.ok(near.score >= 550, `${id}: the right place with a loose 120 km border must reach B (got ${near.score})`);
    for (const [lon, lat] of species.sightings) {
      const [x, y] = lonLatToGrid(lon, lat);
      assert.equal(truth[y * GRID_WIDTH + x], 1, `${id}: a sighting lies outside the range`);
    }
    assert.ok(species.habitat.length >= 3, `${id}: too few habitat clues`);
  }
}

// --- Surveys ---
{
  assert.equal(surveyPoints(800, 0), 800);
  assert.equal(surveyPoints(800, 2), 640);
  assert.equal(bestSurvey([700, 720]), 0, "a slightly better second survey must not cost points");
  assert.equal(bestSurvey([300, 700, 750]), 1);
  assert.equal(isComplete([400]), false);
  assert.equal(isComplete([950]), true);
  assert.equal(isComplete([1, 2, 3]), true);

  const truth = new Uint8Array(TOTAL_CELLS);
  paintGeodesicCircle(truth, 20, 45, 800, 1);
  const south = new Uint8Array(TOTAL_CELLS);
  paintGeodesicCircle(south, 20, 5, 800, 1);
  const miss = surveyFeedback(south, truth);
  assert.deepEqual(miss, { found: "none", stray: "most", heading: { direction: "n", distance: "far" } });
  assert.deepEqual(surveyFeedback(truth, truth), { found: "nearlyAll", stray: "little", heading: null });
  // Across the 180° line the short way round is east, not west.
  const chukotka = new Uint8Array(TOTAL_CELLS), alaska = new Uint8Array(TOTAL_CELLS);
  paintGeodesicCircle(chukotka, 170, 50, 400, 1);
  paintGeodesicCircle(alaska, -165, 50, 400, 1);
  assert.match(surveyFeedback(chukotka, alaska).heading!.direction, /e/);

  const { result, best } = expeditionResult([south, truth], truth);
  assert.equal(best, 1);
  assert.equal(result.score, 900);
  assert.deepEqual(result.surveyScores, [0, 1000]);
}

// --- Saved progress survives the scoring change ---
{
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
  (globalThis as { window?: unknown }).window = globalThis;
  const old = { ...perfect, score: 302, grade: "D" as const, scoringVersion: undefined };
  store.set("geofauna_stats_v2", JSON.stringify({
    ...getDefaultStats(), gamesPlayed: 5, gamesCompleted: 5, currentStreak: 4, maxStreak: 9, averageScore: 302,
    gradeCounts: { S: 0, A: 0, B: 1, C: 1, D: 3 },
    dailyHistory: { "2026-12-25": { dayNumber: 4, dateKey: "2026-12-25", speciesId: "koala", completed: true, scoreResult: old, timestamp: 1 } },
  }));
  const migrated = getStoredStats();
  assert.equal(migrated.currentStreak, 4);
  assert.deepEqual(migrated.legacy, { gamesCompleted: 5, averageScore: 302, gradeCounts: { S: 0, A: 0, B: 1, C: 1, D: 3 } });
  assert.deepEqual(upgradeStats(migrated), migrated, "upgrading twice must change nothing");
  assert.deepEqual([getFieldGuide().koala.plays, getFieldGuide().koala.best], [1, null], "past dailies are in the guide, without their old-formula scores");

  const after = recordGameResult("2026-12-26", "greater-flamingo", { ...perfect, score: 800 }, encodeRle(exactRange), true);
  assert.equal(after.currentStreak, 5, "the streak carries over the scoring change");
  assert.equal(after.averageScore, 800, "the new average holds only new results");
  assert.equal(after.gamesCompleted, 6);
  assert.equal(recordGameResult("2026-12-26", "greater-flamingo", perfect, "", true).gamesCompleted, 6, "a day counts once");
  recordGameResult("2026-12-26", "koala", { ...perfect, score: 600, grade: "B" }, "", false);
  assert.equal(getStoredStats().averageScore, 700);
  assert.equal(getStoredStats().currentStreak, 5, "unlimited play leaves the streak alone");
  assert.equal(liveStreak(getStoredStats(), new Date(2026, 11, 27, 9)), 5, "yesterday's streak is still alive");
  assert.equal(liveStreak(getStoredStats(), new Date(2026, 11, 28, 9)), 0, "a missed day ends the streak on display");
  assert.deepEqual([getFieldGuide().koala.plays, getFieldGuide().koala.best], [2, 600]);
}

console.log(`Game-logic checks passed (${index.length} species).`);
