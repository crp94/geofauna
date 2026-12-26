import type { Language, ScoreResult } from "../types/species";
import { GRID_WIDTH, decodeRle, gridToLonLat } from "./maskCompression";
import { getTranslation } from "./i18n";
import { SITE_URL, localePath } from "./locale";
import { accent, ink, paint, paper, rule, surveyColors } from "./theme";

export interface ShareInput {
  lang: Language;
  /** Null outside the daily. */
  dayNumber: number | null;
  /** Only for unlimited play: naming the daily species would spoil it. */
  speciesName: string | null;
  result: ScoreResult;
}

const square = (accuracy: number) => (accuracy >= 750 ? "🟩" : accuracy >= 550 ? "🟨" : accuracy >= 350 ? "🟧" : "🟥");

export function shareText({ lang, dayNumber, speciesName, result }: ShareInput): string {
  const heading = dayNumber !== null ? `GeoFauna #${dayNumber}` : `GeoFauna · ${speciesName}`;
  const surveys = (result.surveyScores ?? [result.score]).map(square).join("");
  return `${heading}\n${surveys} ${result.score}/1000 (${result.grade})\n${SITE_URL}${localePath(lang, "/")}`;
}

/**
 * Draws the player's painting as a shape with no map, scale or place name, so
 * the daily card shows what they did without giving the answer away.
 */
export async function drawShareCard(input: ShareInput, maskRle: string, truthRle: string): Promise<Blob | null> {
  const size = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  await document.fonts?.ready;
  const styles = getComputedStyle(document.documentElement);
  const display = styles.getPropertyValue("--font-display").trim() || "Georgia, serif";
  const mono = styles.getPropertyValue("--font-mono").trim() || "monospace";

  ctx.fillStyle = paper.base;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = rule.strong;
  ctx.lineWidth = 3;
  ctx.strokeRect(28, 28, size - 56, size - 56);
  ctx.lineWidth = 1;
  ctx.strokeRect(40, 40, size - 80, size - 80);

  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = ink[900];
  ctx.font = `600 60px ${display}`;
  ctx.fillText(input.dayNumber !== null ? `GeoFauna #${input.dayNumber}` : "GeoFauna", 84, 136);
  ctx.fillStyle = ink[700];
  ctx.font = `italic 400 36px ${display}`;
  ctx.fillText(input.speciesName ?? getTranslation(input.lang, "shareCardHint"), 84, 190);

  // --- the painting ---
  const mask = decodeRle(maskRle);
  const truth = decodeRle(truthRle);
  const used = new Uint8Array(GRID_WIDTH);
  let latSum = 0;
  let count = 0;
  mask.forEach((v, i) => {
    if (!v) return;
    used[i % GRID_WIDTH] = 1;
    latSum += gridToLonLat(0, Math.floor(i / GRID_WIDTH))[1];
    count++;
  });
  if (count > 0) {
    // Cut at the widest empty band of longitudes so shapes across 180° stay whole.
    let start = 0;
    let widest = -1;
    for (let x = 0; x < GRID_WIDTH; x++) {
      let gap = 0;
      while (gap < GRID_WIDTH && !used[(x + gap) % GRID_WIDTH]) gap++;
      if (gap > widest) {
        widest = gap;
        start = (x + gap) % GRID_WIDTH;
      }
    }
    const squeeze = Math.max(0.35, Math.cos(((latSum / count) * Math.PI) / 180));
    const cells: Array<[number, number, boolean]> = [];
    let x1 = 0, y0 = Infinity, y1 = -Infinity;
    mask.forEach((v, i) => {
      if (!v) return;
      const x = (((i % GRID_WIDTH) - start + GRID_WIDTH) % GRID_WIDTH) * squeeze;
      const y = Math.floor(i / GRID_WIDTH);
      cells.push([x, y, truth[i] === 1]);
      x1 = Math.max(x1, x + squeeze);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y + 1);
    });
    const box = { x: 100, y: 240, w: size - 200, h: 510 };
    const scale = Math.min(box.w / x1, box.h / (y1 - y0), 60);
    const ox = box.x + (box.w - x1 * scale) / 2;
    const oy = box.y + (box.h - (y1 - y0) * scale) / 2;
    for (const [x, y, hit] of cells) {
      ctx.fillStyle = hit ? paint.overlapInk : paint.overestimate;
      ctx.fillRect(ox + x * scale, oy + (y - y0) * scale, squeeze * scale + 0.6, scale + 0.6);
    }
  }

  // --- the score ---
  ctx.fillStyle = ink[900];
  ctx.font = `600 120px ${display}`;
  const score = String(input.result.score);
  ctx.fillText(score, 84, 910);
  const width = ctx.measureText(score).width;
  ctx.fillStyle = ink[500];
  ctx.font = `500 40px ${mono}`;
  ctx.fillText("/1000", 96 + width, 910);
  ctx.textAlign = "right";
  ctx.fillStyle = accent.ink;
  ctx.font = `600 120px ${display}`;
  ctx.fillText(input.result.grade, size - 84, 910);
  ctx.textAlign = "left";
  ctx.fillStyle = ink[700];
  ctx.font = `500 32px ${mono}`;
  (input.result.surveyScores ?? []).forEach((accuracy, i) => {
    const x = 84 + i * 150;
    ctx.fillStyle = surveyColors[accuracy >= 750 ? 0 : accuracy >= 550 ? 1 : accuracy >= 350 ? 2 : 3];
    ctx.fillRect(x, 958, 26, 26);
    ctx.fillStyle = ink[700];
    ctx.fillText(String(accuracy), x + 38, 983);
  });
  ctx.textAlign = "right";
  ctx.font = `400 26px ${mono}`;
  ctx.fillStyle = ink[500];
  ctx.fillText("geofauna.carlosrodriguezpardo.es", size - 84, 983);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

export function shareCardName(dayNumber: number | null): string {
  return dayNumber !== null ? `geofauna-${dayNumber}.png` : "geofauna.png";
}

