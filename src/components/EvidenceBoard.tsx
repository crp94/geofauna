"use client";

import React from "react";
import { Leaf, Lock, MapPin } from "lucide-react";
import type { Language, PlaySpecies } from "../types/species";
import { bandText, feedbackText, layerName } from "../lib/evidenceText";
import { fill, getTranslation } from "../lib/i18n";
import { ENV_YEARS } from "../lib/envGrid";
import type { Survey } from "../lib/survey";

interface EvidenceBoardProps {
  species: PlaySpecies;
  surveys: Survey[];
  finished: boolean;
  showHabitat: boolean;
  onToggleHabitat: () => void;
  habitatFailed: boolean;
  lang: Language;
}

function Locked({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2 py-2.5 text-sm text-ink-500">
      <Lock className="h-3.5 w-3.5 shrink-0" /> {children}
    </li>
  );
}

const latitude = (lat: number) => `${Math.abs(Math.round(lat))}° ${lat >= 0 ? "N" : "S"}`;

export function EvidenceBoard({ species, surveys, finished, showHabitat, onToggleHabitat, habitatFailed, lang }: EvidenceBoardProps) {
  const t = (key: Parameters<typeof getTranslation>[1]) => getTranslation(lang, key);
  const habitatOpen = finished || surveys.length >= 1;
  const sightingsOpen = finished || surveys.length >= 2;
  const [, south, , north] = species.range.bounds;

  return (
    <section className="rounded-lg border border-rule-strong bg-paper-raised px-4 py-3 shadow-paper" aria-label={t("evidenceBoard")}>
      <h2 className="font-display text-lg font-semibold text-ink-900">{t("evidenceBoard")}</h2>
      <ul className="divide-y divide-rule">
        {surveys.map((survey, i) => (
          <li key={i} className="py-2.5 text-sm leading-relaxed text-ink-700">
            <strong className="text-ink-900">{fill(lang, "surveyReport", { n: i + 1, score: survey.accuracy })}</strong>
            <br />
            {feedbackText(survey.feedback, lang)}
          </li>
        ))}

        {habitatOpen ? (
          <li className="py-2.5 text-sm text-ink-700">
            <h3 className="flex items-center gap-2 font-semibold text-ink-900">
              <Leaf className="h-4 w-4 text-paint-habitatInk" /> {t("habitatTitle")}
            </h3>
            <p className="mt-1 text-[12px] text-ink-500">{t("habitatBody")}</p>
            <dl className="mt-2 space-y-1">
              {species.habitat.map((band) => (
                <div key={band.key} className="flex flex-wrap justify-between gap-x-3">
                  <dt>{layerName(band.key, lang)}</dt>
                  <dd className="font-semibold text-ink-900">{bandText(band, lang)}</dd>
                </div>
              ))}
            </dl>
            {!finished && (
              <>
                <label className="mt-2 flex min-h-8 cursor-pointer items-center gap-2 font-semibold text-paint-habitatInk">
                  <input type="checkbox" checked={showHabitat} onChange={onToggleHabitat} className="h-4 w-4 accent-paint-habitatInk" />
                  {t("habitatShow")}
                </label>
                <p className="text-[12px] text-ink-500">{habitatFailed ? t("habitatFailed") : t("habitatNote")}</p>
              </>
            )}
            <p className="mt-1 text-[12px] text-ink-500">{fill(lang, "envSource", { years: ENV_YEARS.join("–") })}</p>
          </li>
        ) : (
          <Locked>{t("habitatLocked")}</Locked>
        )}

        {sightingsOpen ? (
          <li className="py-2.5 text-sm text-ink-700">
            <h3 className="flex items-center gap-2 font-semibold text-ink-900">
              <MapPin className="h-4 w-4 text-paint-pin" /> {t("sightingsTitle")}
            </h3>
            <p className="mt-1">
              {species.sightings.length > 1
                ? fill(lang, "sightingsBody", { n: species.sightings.length })
                : species.sightings.length === 1
                  ? t("sightingsBodyOne")
                  : fill(lang, "sightingsNone", { south: latitude(south), north: latitude(north) })}
            </p>
          </li>
        ) : (
          <Locked>{t("sightingsLocked")}</Locked>
        )}
      </ul>

      <details className="border-t border-rule pt-2.5 text-[12px] leading-relaxed text-ink-500">
        <summary className="cursor-pointer font-semibold text-ink-700">{t("aboutRange")}</summary>
        <p className="mt-1.5">
          {t("learningRangeBody")} {species.range.provenance.resolution}.{" "}
          <a href={species.range.provenance.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-accent-ink underline decoration-rule">
            {t("methodAndVersion")}
          </a>
        </p>
      </details>
    </section>
  );
}
