import { GRID_HEIGHT, GRID_WIDTH, getCellAreaKm2, haversineDistanceKm } from "./maskCompression";
import { areaWeightedCentroid } from "./maskMath";
import { TOLERANCE_KM, distanceTransform, evaluatePrediction, gradeFor } from "./scoring";
import type { ScoreResult } from "../types/species";

export const MAX_SURVEYS = 3;
/** What an extra survey costs, as a share of its accuracy. */
export const SURVEY_FACTORS = [1, 0.9, 0.8] as const;
/** At this accuracy there is nothing left to look for, so the expedition ends by itself. */
const COMPLETE_ACCURACY = 900;

export type FoundBand = "none" | "little" | "some" | "most" | "nearlyAll";
export type StrayBand = "little" | "some" | "most";
export type Compass = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
export type DistanceBand = "near" | "far" | "veryFar";

/** Deliberately coarse: enough to steer the next survey, not enough to trace the range. */
export interface SurveyFeedback {
  found: FoundBand;
  stray: StrayBand;
  /** Where most of the range still to be found lies, seen from the middle of the painted area. */
  heading: { direction: Compass; distance: DistanceBand } | null;
}

export interface Survey {
  maskRle: string;
  accuracy: number;
  feedback: SurveyFeedback;
}

const COMPASS: Compass[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

function bearing([lon0, lat0]: [number, number], [lon1, lat1]: [number, number]): number {
  const rad = Math.PI / 180;
  const dLon = (lon1 - lon0) * rad;
  const y = Math.sin(dLon) * Math.cos(lat1 * rad);
  const x = Math.cos(lat0 * rad) * Math.sin(lat1 * rad) - Math.sin(lat0 * rad) * Math.cos(lat1 * rad) * Math.cos(dLon);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

export function surveyFeedback(painted: Uint8Array, truth: Uint8Array): SurveyFeedback {
  const toPainted = distanceTransform(painted);
  const toTruth = distanceTransform(truth);
  const missed = new Uint8Array(truth.length);
  let truthArea = 0, hitArea = 0, paintedArea = 0, strayArea = 0, missedArea = 0;
  for (let y = 0; y < GRID_HEIGHT; y++) {
    const area = getCellAreaKm2(y);
    for (let x = 0; x < GRID_WIDTH; x++) {
      const i = y * GRID_WIDTH + x;
      if (truth[i]) {
        truthArea += area;
        if (painted[i]) hitArea += area;
        else if (toPainted[i] > TOLERANCE_KM) {
          missed[i] = 1;
          missedArea += area;
        }
      }
      if (painted[i]) {
        paintedArea += area;
        if (toTruth[i] > TOLERANCE_KM) strayArea += area;
      }
    }
  }
  const recall = truthArea ? hitArea / truthArea : 0;
  const strayShare = paintedArea ? strayArea / paintedArea : 0;
  const found: FoundBand =
    recall === 0 ? "none" : recall < 0.25 ? "little" : recall < 0.6 ? "some" : recall < 0.9 ? "most" : "nearlyAll";
  const stray: StrayBand = strayShare < 0.15 ? "little" : strayShare < 0.5 ? "some" : "most";

  let heading: SurveyFeedback["heading"] = null;
  if (missedArea > truthArea * 0.05) {
    const from = areaWeightedCentroid(painted);
    const to = areaWeightedCentroid(missed);
    if (from && to) {
      const km = haversineDistanceKm(...from, ...to);
      if (km > TOLERANCE_KM) {
        heading = {
          direction: COMPASS[Math.round(bearing(from, to) / 45) % 8],
          distance: km < 1500 ? "near" : km < 5000 ? "far" : "veryFar",
        };
      }
    }
  }
  return { found, stray, heading };
}

export function isComplete(accuracies: number[]): boolean {
  return accuracies.length >= MAX_SURVEYS || accuracies[accuracies.length - 1] >= COMPLETE_ACCURACY;
}

/** Points a survey is worth once its position in the expedition is taken into account. */
export function surveyPoints(accuracy: number, index: number): number {
  return Math.round(accuracy * SURVEY_FACTORS[Math.min(index, SURVEY_FACTORS.length - 1)]);
}

/** The survey that counts: the one worth most, so another survey can never lower a result. */
export function bestSurvey(accuracies: number[]): number {
  let best = 0;
  accuracies.forEach((accuracy, i) => {
    if (surveyPoints(accuracy, i) > surveyPoints(accuracies[best], best)) best = i;
  });
  return best;
}

/** Final result for an expedition. `masks` holds each survey's painted cells, in order. */
export function expeditionResult(masks: Uint8Array[], truth: Uint8Array): { result: ScoreResult; best: number } {
  const evaluations = masks.map((mask) => evaluatePrediction(mask, truth));
  const surveyScores = evaluations.map((e) => e.score);
  const best = bestSurvey(surveyScores);
  const score = surveyPoints(surveyScores[best], best);
  return { result: { ...evaluations[best], score, grade: gradeFor(score), surveyScores }, best };
}
