import type { EdgeNote, Language } from "../types/species";
import { EnvLayerKey, HabitatBand, envLayer } from "./envGrid";
import { TranslationKey, fill, getTranslation } from "./i18n";
import { formatNumber } from "./locale";
import type { SurveyFeedback } from "./survey";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function layerName(key: EnvLayerKey, lang: Language): string {
  return getTranslation(lang, `layer_${key}` as TranslationKey);
}

/** Indices carry their name in the label already, so they show no unit. */
function unitFor(key: EnvLayerKey, lang: Language): string {
  if (key === "vegetation" || key === "footprint") return "";
  if (key === "precipitation") return getTranslation(lang, "unitPerYear");
  return envLayer(key).units;
}

export function bandText(band: HabitatBand, lang: Language): string {
  const [lo, hi] = band.range;
  return fill(lang, "rangeTo", { lo: formatNumber(lo, lang), hi: formatNumber(hi, lang), unit: unitFor(band.key, lang) }).trim();
}

export function edgeText(note: EdgeNote, lang: Language): string {
  if (note.kind === "sea") return getTranslation(lang, "edgeSea");
  if (note.kind === "land") return getTranslation(lang, "edgeLand");
  if (note.kind === "leavesCoast") return getTranslation(lang, "edgeLeavesCoast");
  if (note.kind === "none" || !note.layer) return getTranslation(lang, "edgeNone");
  return fill(lang, "edgeLayer", {
    layer: layerName(note.layer, lang),
    from: formatNumber(note.from ?? 0, lang),
    to: formatNumber(note.to ?? 0, lang),
    unit: unitFor(note.layer, lang),
  }).replace(/ \.$/, ".");
}

export function sideName(side: EdgeNote["side"], lang: Language): string {
  return getTranslation(lang, `side${capital(side)}` as TranslationKey);
}

export function feedbackText(feedback: SurveyFeedback, lang: Language): string {
  const parts = [
    getTranslation(lang, `found${capital(feedback.found)}` as TranslationKey),
    getTranslation(lang, `stray${capital(feedback.stray)}` as TranslationKey),
  ];
  if (feedback.heading) {
    const { direction, distance } = feedback.heading;
    parts.push(
      fill(lang, `heading${capital(distance)}` as TranslationKey, {
        dir: getTranslation(lang, `dir${direction.toUpperCase()}` as TranslationKey),
      })
    );
  }
  return parts.join(" ");
}
