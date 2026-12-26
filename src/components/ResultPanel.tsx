"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Download, Share2 } from "lucide-react";
import type { EdgeNote, Language, PlaySpecies, ScoreResult } from "../types/species";
import { ENV_LAYERS, EnvLayerKey } from "../lib/envGrid";
import { edgeText, layerName, sideName } from "../lib/evidenceText";
import { getTranslation } from "../lib/i18n";
import { formatNumber, localePath } from "../lib/locale";
import { ShareInput, drawShareCard, shareCardName, shareText } from "../lib/shareCard";
import { envRamp } from "../lib/theme";
import { trackGameEvent } from "../lib/analytics";

const STAMP: Record<ScoreResult["grade"], string> = {
  S: "text-accent-ink border-accent bg-accent-soft",
  A: "text-accent-ink border-accent bg-accent-soft",
  B: "text-iucn-lc-text border-iucn-lc-edge bg-iucn-lc-fill",
  C: "text-ochre border-ochre bg-ochre-soft",
  D: "text-terracotta-ink border-terracotta bg-terracotta-soft",
};

interface ResultPanelProps {
  species: PlaySpecies;
  result: ScoreResult;
  maskRle: string;
  dayNumber: number | null;
  speciesName: string;
  lang: Language;
  onNext?: () => void;
  nextLabel?: string;
  heatKey: EnvLayerKey | null;
  onSelectHeat: (key: EnvLayerKey | null) => void;
  children?: React.ReactNode;
}

export function ResultPanel(props: ResultPanelProps) {
  const { species, result, maskRle, dayNumber, speciesName, lang, onNext, nextLabel, children } = props;
  const t = (key: Parameters<typeof getTranslation>[1]) => getTranslation(lang, key);
  const [card, setCard] = useState<{ blob: Blob; url: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const share: ShareInput = useMemo(
    () => ({ lang, dayNumber, speciesName: dayNumber === null ? speciesName : null, result }),
    [lang, dayNumber, speciesName, result]
  );

  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    void drawShareCard(share, maskRle, species.range.rleMask).then((blob) => {
      if (!blob || cancelled) return;
      url = URL.createObjectURL(blob);
      setCard({ blob, url });
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
      setCard(null);
    };
  }, [share, maskRle, species.range.rleMask]);

  const handleShare = async () => {
    const mode = dayNumber === null ? "unlimited" : "daily";
    const track = (method: "native" | "clipboard") => {
      trackGameEvent("result_shared", { mode, grade: result.grade, score_band: Math.floor(result.score / 100) * 100 });
      trackGameEvent("share_completed", { method, mode, grade: result.grade });
    };
    const text = shareText(share);
    if (navigator.share) {
      const files = card ? [new File([card.blob], shareCardName(dayNumber), { type: "image/png" })] : [];
      const payload: ShareData = files.length && navigator.canShare?.({ files }) ? { text, files } : { text };
      try {
        await navigator.share(payload);
        track("native");
        return;
      } catch (error) {
        // Closing the share sheet is a choice, not a failure to work around.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      track("clipboard");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard blocked: the image button still works.
    }
  };

  const numbers: Array<[string, string]> = [
    [t("precisionShort"), `${formatNumber(result.precision, lang)}%`],
    [t("recallShort"), `${formatNumber(result.recall, lang)}%`],
    [t("iouShort"), `${formatNumber(result.iou, lang)}%`],
    [t("meanMissLabel"), `${formatNumber(result.meanMissDistanceKm ?? 0, lang)} km`],
    [t("hitLabel"), `${formatNumber(result.truePositiveAreaKm2, lang)} km²`],
    [t("overestimatedLabel"), `${formatNumber(result.falsePositiveAreaKm2, lang)} km²`],
    [t("missedLabel"), `${formatNumber(result.falseNegativeAreaKm2, lang)} km²`],
  ];

  return (
    <section className="space-y-5 rounded-lg border border-rule-strong bg-paper-raised p-4 shadow-paper sm:p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:justify-between">
        <div className="space-y-3">
          <div className="flex items-center gap-4">
            <span className={`stamp animate-stamp-in px-3 py-1.5 text-lg ${STAMP[result.grade]}`}>{result.grade}</span>
            <h2 className="font-display text-5xl text-ink-900">
              {result.score}
              <span className="ml-1 font-mono text-base text-ink-500">/1000</span>
            </h2>
          </div>
          {result.surveyScores ? (
            <ol className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-700">
              {result.surveyScores.map((score, i) => (
                <li key={i}>
                  {i + 1}. <strong className="text-ink-900">{score}</strong>
                </li>
              ))}
            </ol>
          ) : null}
          <p className="max-w-md text-[12px] leading-relaxed text-ink-500">
            {result.scoringVersion === 2 ? `${t("bestCounts")} ${t("scoreHow")}` : t("oldScoring")}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleShare} className="flex min-h-10 items-center gap-1.5 rounded-md bg-accent px-4 text-sm font-semibold text-paper-raised hover:bg-accent-ink">
              {copied ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
              {copied ? t("copied") : t("share")}
            </button>
            {card && (
              <a href={card.url} download={shareCardName(dayNumber)} className="flex min-h-10 items-center gap-1.5 rounded-md border border-rule-strong px-4 text-sm font-semibold text-ink-700 hover:bg-paper-sunken">
                <Download className="h-4 w-4" /> {t("shareSaveImage")}
              </a>
            )}
            {onNext && (
              <button type="button" onClick={onNext} className="flex min-h-10 items-center gap-1.5 rounded-md border border-rule-strong px-4 text-sm font-semibold text-ink-700 hover:bg-paper-sunken">
                {nextLabel} <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        {card && (
          <figure className="w-40 shrink-0">
            {/* A blob made in the browser: next/image has nothing to optimise. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={card.url} alt={t("shareCardAlt")} width={160} height={160} className="rounded border border-rule" />
            {dayNumber !== null && <figcaption className="mt-1 text-[12px] leading-snug text-ink-500">{t("shareNoSpoilers")}</figcaption>}
          </figure>
        )}
      </div>

      <EdgeCard {...props} />

      <details className="border-t border-rule pt-3 text-sm text-ink-700">
        <summary className="cursor-pointer font-semibold">{t("numbersTitle")}</summary>
        <dl className="mt-2 grid grid-cols-1 gap-x-8 gap-y-1 sm:grid-cols-2">
          {numbers.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3">
              <dt>{label.replace(/:$/, "")}</dt>
              <dd className="font-mono text-ink-900">{value}</dd>
            </div>
          ))}
        </dl>
      </details>

      {children}

      <Link href={localePath(lang, `/species/${species.id}`)} className="inline-flex items-center gap-1 text-sm font-semibold text-accent-ink underline decoration-rule hover:text-accent">
        {t("readMore")} <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </section>
  );
}

export function EdgeList({ edges, lang }: { edges: EdgeNote[]; lang: Language }) {
  // Sides that say the same thing share a row; "no clear change" goes last.
  const rows = new Map<string, string[]>();
  for (const note of [...edges].sort((a, b) => Number(a.kind === "none") - Number(b.kind === "none"))) {
    const text = edgeText(note, lang);
    rows.set(text, [...(rows.get(text) ?? []), sideName(note.side, lang)]);
  }
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
      {Array.from(rows).map(([text, sides]) => (
        <React.Fragment key={text}>
          <dt className="max-w-36 font-semibold text-ink-900">{sides.join(", ")}</dt>
          <dd className="text-ink-700">{text}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

function EdgeCard({ species, lang, heatKey, onSelectHeat }: ResultPanelProps) {
  const t = (key: Parameters<typeof getTranslation>[1]) => getTranslation(lang, key);
  const seaBased = species.habitat.some((band) => band.key === "seaTemperature" || band.key === "depth");
  const layers = ENV_LAYERS.filter((layer) => layer.realm === (seaBased ? "sea" : "land"));
  const chip = (active: boolean) =>
    `min-h-8 rounded-md border px-2.5 text-[12px] font-semibold transition-colors ${
      active ? "border-accent bg-accent-soft text-accent-ink" : "border-rule bg-paper-raised text-ink-700 hover:bg-paper-sunken"
    }`;
  return (
    <div className="border-t border-rule pt-4">
      <h3 className="font-display text-xl font-semibold text-ink-900">{t("edgeTitle")}</h3>
      <p className="mt-1 text-sm text-ink-700">{t("edgeIntro")}</p>
      <EdgeList edges={species.edges} lang={lang} />
      <p className="mt-3 text-[12px] font-semibold text-ink-700">{t("edgeMapHint")}</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={heatKey === null} onClick={() => onSelectHeat(null)} className={chip(heatKey === null)}>
          {t("edgeMyResult")}
        </button>
        {layers.map((layer) => (
          <button key={layer.key} type="button" aria-pressed={heatKey === layer.key} onClick={() => onSelectHeat(layer.key)} className={chip(heatKey === layer.key)}>
            {layerName(layer.key, lang)}
          </button>
        ))}
      </div>
      <p className="mt-3 text-[12px] leading-relaxed text-ink-500">{t("edgeCaveat")}</p>
    </div>
  );
}

export function RampKey({ low, high }: { low: string; high: string }) {
  return (
    <span className="flex items-center gap-1.5">
      {low}
      <span className="flex h-2.5 w-28 overflow-hidden rounded-sm border border-rule">
        {envRamp.map((color) => (
          <span key={color} className="flex-1" style={{ background: color }} />
        ))}
      </span>
      {high}
    </span>
  );
}
