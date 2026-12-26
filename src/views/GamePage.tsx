"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import confetti from "canvas-confetti";
import { Clock, Filter, Flag, History, Send, Shuffle } from "lucide-react";
import habitatMasks from "../data/habitat-masks.json";
import type { DifficultyTier, GameMode, HabitatRealm, Language, ScoreResult } from "../types/species";
import { Header } from "../components/Header";
import { SpeciesCard } from "../components/SpeciesCard";
import { EvidenceBoard } from "../components/EvidenceBoard";
import { HeatLayer, MapCanvas } from "../components/MapCanvas";
import { MapToolbar } from "../components/MapToolbar";
import { RampKey, ResultPanel } from "../components/ResultPanel";
import { ConservationCard } from "../components/ConservationCard";
import { StatsModal } from "../components/StatsModal";
import { RulesModal } from "../components/RulesModal";
import { LanguageModal } from "../components/LanguageModal";
import { DailyCommunityStats } from "../components/DailyCommunityStats";
import { SiteFooter } from "../components/SiteFooter";
import { CATALOGUE, TRIPS, TRIP_KEYS, TaxonFilter, TripKey, matchesTaxon, nextStop } from "../lib/catalogue";
import { dailySpeciesId, dayNumberFor, msToLocalMidnight, toLocalDateKey } from "../lib/dailySchedule";
import { EnvLayerKey, dequantise, envLayer, envPlane, habitatMatch, loadEnvGrid, roundEnv } from "../lib/envGrid";
import { feedbackText } from "../lib/evidenceText";
import { TranslationKey, fill, getTranslation } from "../lib/i18n";
import { formatNumber, localePath, localised } from "../lib/locale";
import { TOTAL_CELLS, decodeRle, encodeRle } from "../lib/maskCompression";
import {
  getDailyProgress,
  getDefaultStats,
  getFieldGuide,
  getStoredLanguage,
  getStoredRound,
  getStoredStats,
  liveStreak,
  recordGameResult,
  setStoredLanguage,
  storeRound,
} from "../lib/storage";
import { MAX_SURVEYS, Survey, expeditionResult, isComplete, surveyFeedback, surveyPoints, bestSurvey } from "../lib/survey";
import { evaluatePrediction } from "../lib/scoring";
import { submitDailyScore } from "../lib/dailyStats";
import { playScoreReveal } from "../lib/sound";
import { trackGameEvent } from "../lib/analytics";
import { confettiColors } from "../lib/theme";
import { useSpecies } from "../lib/useSpecies";

const REALM_MASK: Record<HabitatRealm, string> = {
  Terrestrial: habitatMasks.land,
  Freshwater: habitatMasks.land,
  Coastal: habitatMasks.coast,
  Marine: habitatMasks.sea,
};

const TAXA: Array<{ value: TaxonFilter; label: TranslationKey }> = [
  { value: "Mammalia", label: "taxonMammals" },
  { value: "Aves", label: "taxonBirds" },
  { value: "Reptilia", label: "taxonReptiles" },
  { value: "Amphibia", label: "taxonAmphibians" },
  { value: "Fish", label: "taxonFish" },
  { value: "Insecta", label: "taxonInsects" },
];
const TIERS: Array<{ value: DifficultyTier; label: TranslationKey }> = [
  { value: "iconic", label: "difficultyIconic" },
  { value: "regional", label: "difficultyRegional" },
  { value: "endemic", label: "difficultyEndemic" },
];

const emptyMask = () => new Uint8Array(TOTAL_CELLS);

function durationBand(ms: number): string {
  if (ms < 30_000) return "<30s";
  if (ms < 60_000) return "30-60s";
  if (ms < 180_000) return "1-3m";
  if (ms < 600_000) return "3-10m";
  return ">10m";
}

function streakBand(streak: number): string {
  if (streak <= 3) return String(streak);
  if (streak <= 7) return "4-7";
  return streak <= 30 ? "8-30" : "30+";
}

interface Finished {
  result: ScoreResult;
  /** The survey that counted. */
  maskRle: string;
}

/** The stored result of a daily that is already over, whichever tab finished it. */
function savedDaily(dateKey: string, speciesId: string): Finished | null {
  const progress = getDailyProgress(dateKey);
  if (!progress?.completed || !progress.scoreResult || progress.speciesId !== speciesId) return null;
  return { result: progress.scoreResult, maskRle: progress.drawnMaskRle ?? "" };
}

export function GamePage({ lang }: { lang: Language }) {
  const t = useCallback((key: TranslationKey) => getTranslation(lang, key), [lang]);

  // --- Which species ------------------------------------------------------
  // Unknown until the browser says what day it is: the page is prebuilt, so a
  // date taken while building would show an old expedition.
  const [dateKey, setDateKey] = useState<string | null>(null);
  const [mode, setMode] = useState<GameMode>("daily");
  const [practiceId, setPracticeId] = useState<string | null>(null);
  const [trip, setTrip] = useState<TripKey | null>(null);
  const [round, setRound] = useState(0);
  const dayNumber = dateKey ? dayNumberFor(dateKey) : null;
  const speciesId = mode === "daily" ? (dayNumber ? dailySpeciesId(dayNumber) : null) : practiceId;
  const { species, failed, retry } = useSpecies(speciesId);
  const roundKey = `${mode}:${mode === "daily" ? dateKey : ""}:${speciesId}:${round}`;

  // --- The expedition -----------------------------------------------------
  const [userMask, setUserMask] = useState<Uint8Array>(emptyMask);
  const [undoStack, setUndoStack] = useState<Uint8Array[]>([]);
  const [surveys, setSurveys] = useState<Survey[]>([]);
  const [finished, setFinished] = useState<Finished | null>(null);
  /** The round the state above belongs to; nothing is drawn or saved for another one. */
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const viewedAt = useRef(0);
  /** Practice species already dealt this session. */
  const dealt = useRef(new Set<string>());

  // --- Tools and overlays ---------------------------------------------------
  const [tool, setTool] = useState<"brush" | "eraser" | "pan">("brush");
  const [brushRadiusKm, setBrushRadiusKm] = useState(450);
  const [stayInRealm, setStayInRealm] = useState(true);
  const [showHabitat, setShowHabitat] = useState(true);
  const [heatKey, setHeatKey] = useState<EnvLayerKey | null>(null);
  const [envBytes, setEnvBytes] = useState<Uint8Array | null>(null);
  const [envFailed, setEnvFailed] = useState(false);

  const [difficulty, setDifficulty] = useState<DifficultyTier | "all">("all");
  const [taxon, setTaxon] = useState<TaxonFilter>("all");
  const [modal, setModal] = useState<"stats" | "rules" | "language" | null>(null);
  const [stats, setStats] = useState(getDefaultStats);
  const [countdown, setCountdown] = useState("");
  /** Midnight has passed since the daily on screen began. */
  const [newDay, setNewDay] = useState(false);
  const mapTop = useRef<HTMLDivElement>(null);

  // --- Start-up -------------------------------------------------------------
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const asked = params.get("lang");
    if (asked === "en" || asked === "es" || asked === "it") {
      setStoredLanguage(asked);
      params.delete("lang");
    }
    // Links from before /es and /it existed, and players who chose a language then, land on "/".
    const preferred = asked === "es" || asked === "it" || asked === "en" ? asked : lang === "en" ? getStoredLanguage() : lang;
    if (preferred && preferred !== lang) {
      const query = params.toString();
      window.location.replace(localePath(preferred as Language, "/") + (query ? `?${query}` : ""));
      return;
    }
    setStats(getStoredStats());
    setDateKey(toLocalDateKey(new Date()));
    const wantedTrip = TRIP_KEYS.find((key) => key === params.get("trip"));
    const wantedSpecies = CATALOGUE.find((s) => s.id === params.get("species"))?.id;
    if (wantedTrip) {
      const guide = getFieldGuide();
      setTrip(wantedTrip);
      setPracticeId(wantedSpecies && TRIPS[wantedTrip].includes(wantedSpecies) ? wantedSpecies : nextStop(wantedTrip, (id) => id in guide, null));
      setMode("unlimited");
    } else if (wantedSpecies) {
      setPracticeId(wantedSpecies);
      setMode("unlimited");
    }
  }, [lang]);

  // Load the state of the round being shown.
  useEffect(() => {
    if (!species || !dateKey) return;
    setUndoStack([]);
    setHeatKey(null);
    setShowHabitat(true);
    setTool("brush");
    setStayInRealm(true);
    let nextMask: Uint8Array = emptyMask();
    let nextSurveys: Survey[] = [];
    let nextFinished: Finished | null = null;
    if (mode === "daily") {
      const stored = getStoredRound(dateKey, species.id);
      nextFinished = savedDaily(dateKey, species.id);
      if (nextFinished) {
        nextMask = decodeRle(nextFinished.maskRle);
        nextSurveys = stored?.surveys ?? [];
      } else if (stored) {
        nextSurveys = stored.surveys;
        nextMask = decodeRle(stored.maskRle);
      }
    }
    setUserMask(nextMask);
    setSurveys(nextSurveys);
    setFinished(nextFinished);
    setReadyFor(roundKey);
    viewedAt.current = Date.now();
    trackGameEvent("game_viewed", { mode, species_id: species.id, taxon: species.taxonClass });
    // roundKey covers mode, date, species and replay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [species, roundKey]);
  const ready = species !== null && readyFor === roundKey;

  // Roll over at midnight, but never pull an expedition or its result away from someone on it.
  const hasDrawn = useMemo(() => userMask.includes(1), [userMask]);
  const untouched = !finished && !hasDrawn && surveys.length === 0 && undoStack.length === 0;
  useEffect(() => {
    if (!dateKey) return;
    const tick = () => {
      const now = new Date();
      const today = toLocalDateKey(now);
      setNewDay(today !== dateKey);
      if (untouched || mode !== "daily") setDateKey(today);
      const minutes = Math.max(0, Math.ceil(msToLocalMidnight(now) / 60_000));
      setCountdown(`${Math.floor(minutes / 60)} h ${minutes % 60} min`);
    };
    tick();
    const timer = window.setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [dateKey, mode, untouched]);

  // --- Environmental layers ---------------------------------------------------
  const wantsEnv = (surveys.length > 0 && !finished) || heatKey !== null;
  useEffect(() => {
    if (!wantsEnv || envBytes) return;
    let cancelled = false;
    setEnvFailed(false);
    loadEnvGrid().then(
      (bytes) => !cancelled && setEnvBytes(bytes),
      () => !cancelled && setEnvFailed(true)
    );
    return () => {
      cancelled = true;
    };
  }, [wantsEnv, envBytes, surveys.length, heatKey]);

  const realmMask = useMemo(() => (species ? decodeRle(REALM_MASK[species.realm]) : null), [species]);
  const truth = useMemo(() => (species ? decodeRle(species.range.rleMask) : null), [species]);
  const habitat = useMemo(
    () => (envBytes && species && realmMask ? habitatMatch(envBytes, species.habitat, realmMask) : null),
    [envBytes, species, realmMask]
  );
  const heat = useMemo<HeatLayer | null>(() => {
    if (!envBytes || !heatKey) return null;
    const plane = new Uint8Array(envPlane(envBytes, heatKey));
    const within = decodeRle(envLayer(heatKey).realm === "land" ? habitatMasks.land : habitatMasks.sea);
    const values: number[] = [];
    for (let i = 0; i < TOTAL_CELLS; i++) {
      if (!within[i]) plane[i] = 0;
      if (plane[i]) values.push(plane[i]);
    }
    // Colors span the middle 96% of values, or a few extremes would flatten the rest.
    values.sort((a, b) => a - b);
    return { plane, span: [values[Math.floor(values.length * 0.02)], values[Math.floor(values.length * 0.98)]] };
  }, [envBytes, heatKey]);

  // --- Painting ---------------------------------------------------------------
  const lastRle = surveys.length ? surveys[surveys.length - 1].maskRle : null;
  const maskRle = useMemo(() => encodeRle(userMask), [userMask]);
  const changed = hasDrawn && maskRle !== lastRle;

  useEffect(() => {
    if (!ready || mode !== "daily" || finished || !dateKey || !species) return;
    // Another tab may have finished this day; its surveys must stay as they were filed.
    if (savedDaily(dateKey, species.id)) return;
    // An emptied map is saved too, or a reload would bring the cleared drawing back.
    if (hasDrawn || surveys.length || getStoredRound(dateKey, species.id)) storeRound({ dateKey, speciesId: species.id, surveys, maskRle });
  }, [ready, mode, finished, dateKey, species, surveys, maskRle, hasDrawn]);

  const replaceMask = (next: Uint8Array) => {
    if (next.every((v, i) => v === userMask[i])) return;
    setUndoStack((stack) => [...stack.slice(-15), userMask]);
    setUserMask(next);
  };
  const undo = () => {
    if (!undoStack.length) return;
    setUserMask(undoStack[undoStack.length - 1]);
    setUndoStack((stack) => stack.slice(0, -1));
  };

  // --- Surveys ------------------------------------------------------------------
  const finish = (filed: Survey[]) => {
    if (!species || !truth || !dateKey) return;
    const saved = mode === "daily" ? savedDaily(dateKey, species.id) : null;
    if (saved) {
      // Already finished in another tab: that result is the one that counts.
      setFinished(saved);
      setUserMask(decodeRle(saved.maskRle));
      setSurveys(getStoredRound(dateKey, species.id)?.surveys ?? []);
      setUndoStack([]);
      setStats(getStoredStats());
      return;
    }
    const { result, best } = expeditionResult(filed.map((s) => decodeRle(s.maskRle)), truth);
    const counted = filed[best].maskRle;
    setFinished({ result, maskRle: counted });
    setUserMask(decodeRle(counted));
    setUndoStack([]);
    playScoreReveal(result.grade);
    if ((result.grade === "S" || result.grade === "A") && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      void confetti({ particleCount: 70, spread: 60, origin: { y: 0.7 }, colors: [...confettiColors] });
    }

    if (mode === "daily") storeRound({ dateKey, speciesId: species.id, surveys: filed, maskRle: counted });
    const updated = recordGameResult(dateKey, species.id, result, counted, mode === "daily");
    setStats(updated);
    const scoreBand = Math.floor(result.score / 100) * 100;
    trackGameEvent("guess_submitted", {
      mode,
      species_id: species.id,
      taxon: species.taxonClass,
      grade: result.grade,
      score_band: scoreBand,
      iou_band: Math.floor(result.iou / 10) * 10,
      duration_band: durationBand(Date.now() - viewedAt.current),
    });
    if (mode === "daily") {
      void submitDailyScore(dateKey, result.score);
      trackGameEvent("daily_completed", {
        day_number: dayNumberFor(dateKey),
        grade: result.grade,
        score_band: scoreBand,
        streak_band: streakBand(updated.currentStreak),
      });
    }
  };

  const fileSurvey = () => {
    if (!truth || !changed || finished) return;
    const filed: Survey[] = [
      ...surveys,
      { maskRle, accuracy: evaluatePrediction(userMask, truth).score, feedback: surveyFeedback(userMask, truth) },
    ];
    setSurveys(filed);
    setTool("brush");
    if (isComplete(filed.map((s) => s.accuracy))) finish(filed);
    if ((mapTop.current?.getBoundingClientRect().top ?? 0) < 0) mapTop.current?.scrollIntoView({ behavior: "smooth" });
  };

  const showLayer = (key: EnvLayerKey | null) => {
    setHeatKey(key);
    mapTop.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // --- Moving between rounds ------------------------------------------------------
  const pickPractice = (): string => {
    const guide = getFieldGuide();
    const all = CATALOGUE.filter((s) => (difficulty === "all" || s.difficulty === difficulty) && matchesTaxon(s.taxonClass, taxon));
    const fresh = all.filter((s) => !dealt.current.has(s.id));
    const unseen = fresh.filter((s) => !(s.id in guide));
    // Undiscovered species first, then any not dealt this session, then anything but the current one.
    const pool = [unseen, fresh, all.filter((s) => s.id !== practiceId), CATALOGUE].find((list) => list.length > 0)!;
    const { id } = pool[Math.floor(Math.random() * pool.length)];
    dealt.current.add(id);
    return id;
  };
  const goTo = (id: string) => {
    setPracticeId(id);
    setRound((n) => n + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const nextSpecies = () => {
    if (trip) {
      const guide = getFieldGuide();
      goTo(nextStop(trip, (id) => id in guide, practiceId));
      return;
    }
    trackGameEvent("unlimited_next_species", { difficulty, taxon });
    goTo(pickPractice());
  };
  const startToday = () => {
    setDateKey(toLocalDateKey(new Date()));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const selectMode = (next: GameMode) => {
    if (next === mode) {
      if (next === "daily" && finished && newDay) startToday();
      return;
    }
    trackGameEvent("mode_switched", { from: mode, to: next });
    if (next === "unlimited" && !practiceId) setPracticeId(pickPractice());
    if (next === "daily") setTrip(null);
    setMode(next);
  };
  const openModal = (name: "stats" | "rules" | "language") => {
    trackGameEvent("modal_opened", { modal: name });
    setModal(name);
  };
  const changeLanguage = (next: Language) => {
    setStoredLanguage(next);
    trackGameEvent("language_changed", { lang: next });
    const query = new URLSearchParams();
    if (mode === "unlimited" && practiceId) query.set("species", practiceId);
    if (trip) query.set("trip", trip);
    window.location.assign(localePath(next, "/") + (query.toString() ? `?${query}` : ""));
  };

  // --- Text -------------------------------------------------------------------------
  const last = surveys[surveys.length - 1];
  const accuracies = surveys.map((s) => s.accuracy);
  const standing = surveys.length ? surveyPoints(accuracies[bestSurvey(accuracies)], bestSurvey(accuracies)) : 0;
  const yesterday = dayNumber && dayNumber > 1 ? CATALOGUE.find((s) => s.id === dailySpeciesId(dayNumber - 1)) : undefined;
  const announcement = finished
    ? `${t("gradeLabel")} ${finished.result.grade}, ${finished.result.score} / 1000`
    : last
      ? `${fill(lang, "surveyReport", { n: surveys.length, score: last.accuracy })}. ${feedbackText(last.feedback, lang)}`
      : "";
  const heatMeta = heatKey ? envLayer(heatKey) : null;
  const legendItem = (className: string, label: string) => (
    <span className="flex items-center gap-1.5">
      <span className={`h-2.5 w-2.5 ${className}`} /> {label}
    </span>
  );

  return (
    <div className="flex min-h-screen flex-col bg-paper-base text-ink-900">
      <a href="#map" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-paper-raised focus:px-3 focus:py-2 focus:text-sm focus:shadow-lift">
        {t("skipToMap")}
      </a>
      <div aria-live="polite" className="sr-only">{announcement}</div>

      <Header
        mode={mode}
        onSelectMode={selectMode}
        streak={liveStreak(stats)}
        lang={lang}
        dayNumber={mode === "daily" ? dayNumber ?? undefined : undefined}
        onOpenLangModal={() => openModal("language")}
        onOpenStatsModal={() => openModal("stats")}
        onOpenRulesModal={() => openModal("rules")}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 p-2.5 sm:p-5">
        {mode === "unlimited" && (
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[12px]">
            {trip ? (
              <>
                <strong className="font-display text-base text-ink-900">{t(`trip_${trip}` as TranslationKey)}</strong>
                <span className="text-ink-500">{(practiceId ? TRIPS[trip].indexOf(practiceId) : 0) + 1} / {TRIPS[trip].length}</span>
                <button type="button" onClick={() => setTrip(null)} className="min-h-8 px-1 font-semibold text-accent-ink underline decoration-rule">
                  {t("tripLeave")}
                </button>
              </>
            ) : (
              <>
                <Filter className="h-3.5 w-3.5 text-accent" aria-hidden />
                <select aria-label={t("difficulty")} value={difficulty} onChange={(e) => setDifficulty(e.target.value as DifficultyTier | "all")} className="min-h-8 rounded-md border border-rule bg-paper-raised px-2 font-semibold text-ink-700">
                  <option value="all">{t("filterAllDifficulties")}</option>
                  {TIERS.map((item) => <option key={item.value} value={item.value}>{t(item.label)}</option>)}
                </select>
                <select aria-label={t("filterAllClasses")} value={taxon} onChange={(e) => setTaxon(e.target.value as TaxonFilter)} className="min-h-8 rounded-md border border-rule bg-paper-raised px-2 font-semibold text-ink-700">
                  <option value="all">{t("filterAllClasses")}</option>
                  {TAXA.map((item) => <option key={item.value} value={item.value}>{t(item.label)}</option>)}
                </select>
                <button type="button" onClick={nextSpecies} className="flex min-h-8 items-center gap-1.5 rounded-md border border-accent-line bg-accent-soft px-3 font-semibold text-accent-ink">
                  <Shuffle className="h-3.5 w-3.5" /> {t("randomizeSpecies")}
                </button>
              </>
            )}
          </div>
        )}

        {!species || !truth || !ready ? (
          <div className="flex min-h-[70vh] flex-col items-center justify-center gap-3 text-center">
            <h1 className="font-display text-3xl text-ink-900">{t("homeMetaTitle")}</h1>
            <p className="max-w-xl text-sm leading-relaxed text-ink-700">{t("homeMetaDescription")}</p>
            {failed ? (
              <>
                <p className="text-sm font-semibold text-danger">{t("loadFailed")}</p>
                <button type="button" onClick={retry} className="min-h-10 rounded-md bg-accent px-4 text-sm font-semibold text-paper-raised">{t("tryAgain")}</button>
              </>
            ) : (
              <p className="text-sm italic text-ink-500">{t("loadingSpecies")}</p>
            )}
          </div>
        ) : (
          <div className="grid gap-2.5 lg:grid-cols-[19rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-4">
            <SpeciesCard key={species.id} species={species} lang={lang} />

            <div className="min-w-0 space-y-2.5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
              <div id="map" ref={mapTop} tabIndex={-1} className="scroll-mt-28 outline-none sm:scroll-mt-16">
                {!finished && (
                  <p className="mb-1.5 text-sm leading-snug text-ink-700">
                    <strong className="text-ink-900">
                      {last
                        ? fill(lang, "surveyReport", { n: surveys.length, score: last.accuracy })
                        : fill(lang, "surveyOf", { n: 1, max: MAX_SURVEYS })}
                      .
                    </strong>{" "}
                    {last ? `${feedbackText(last.feedback, lang)} ` : t("promptFirst")}
                    {last && <span className="hidden text-ink-500 sm:inline">{t("promptNext")}</span>}
                  </p>
                )}
                <MapCanvas
                  roundKey={roundKey}
                  realm={species.realm}
                  tool={tool}
                  brushRadiusKm={brushRadiusKm}
                  stayInRealm={stayInRealm}
                  userMask={userMask}
                  onUpdateMask={replaceMask}
                  truth={finished ? truth : null}
                  habitat={!finished && surveys.length > 0 && showHabitat ? habitat : null}
                  sightings={finished || surveys.length >= 2 ? species.sightings : NO_SIGHTINGS}
                  heat={heat}
                  lang={lang}
                />
                <div className="mt-1.5 flex flex-wrap sm:min-h-5 items-center gap-x-4 gap-y-1 text-[12px] font-semibold text-ink-700">
                  {finished && heatKey && !heat && envFailed && <span role="alert" className="text-danger">{t("layerFailed")}</span>}
                  {finished && !heat && (
                    <>
                      {legendItem("rounded-sm bg-paint-overlap", t("legendHit"))}
                      {legendItem("rounded-sm bg-paint-overestimate", t("legendOver"))}
                      {legendItem("rounded-sm bg-paint-missed", t("legendMissed"))}
                    </>
                  )}
                  {finished && heat && heatMeta && (
                    <>
                      <RampKey
                        low={formatNumber(roundEnv(heatMeta.key, dequantise(heatMeta, heat.span[0])), lang)}
                        high={`${formatNumber(roundEnv(heatMeta.key, dequantise(heatMeta, heat.span[1])), lang)} ${heatMeta.units === "NDVI" || heatMeta.units === "index" ? "" : heatMeta.key === "precipitation" ? t("unitPerYear") : heatMeta.units}`}
                      />
                      {legendItem("rounded-sm border-2 border-ink-900", t("legendRange"))}
                    </>
                  )}
                  {!finished && surveys.length > 0 && showHabitat && habitat && legendItem("rounded-sm bg-paint-habitat", t("legendHabitat"))}
                  {(finished || surveys.length >= 2) && species.sightings.length > 0 && legendItem("rounded-full bg-paint-pin", t("sightingsTitle"))}
                </div>
              </div>

              {!finished && (
                <>
                  <MapToolbar
                    tool={tool}
                    onSelectTool={setTool}
                    brushRadiusKm={brushRadiusKm}
                    onSelectRadius={setBrushRadiusKm}
                    realm={species.realm}
                    stayInRealm={stayInRealm}
                    onToggleStay={() => setStayInRealm(!stayInRealm)}
                    onUndo={undo}
                    onClear={() => replaceMask(emptyMask())}
                    canUndo={undoStack.length > 0}
                    hasDrawn={hasDrawn}
                    lang={lang}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" disabled={!changed} onClick={fileSurvey} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md bg-accent px-5 text-sm font-semibold text-paper-raised shadow-paper hover:bg-accent-ink disabled:opacity-40 sm:flex-none">
                      <Send className="h-4 w-4" /> {fill(lang, "fileSurvey", { n: surveys.length + 1 })}
                    </button>
                    {surveys.length > 0 && (
                      <button type="button" onClick={() => finish(surveys)} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md border border-rule-strong bg-paper-raised px-5 text-sm font-semibold text-ink-700 hover:bg-paper-sunken sm:flex-none">
                        <Flag className="h-4 w-4" /> {fill(lang, "finishNow", { score: standing })}
                      </button>
                    )}
                    {surveys.length > 0 && !changed && <span className="text-[12px] text-ink-500">{t("changeMapFirst")}</span>}
                  </div>
                </>
              )}

              {finished && (
                <ResultPanel
                  key={roundKey}
                  species={species}
                  result={finished.result}
                  maskRle={finished.maskRle}
                  dayNumber={mode === "daily" ? dayNumber : null}
                  speciesName={localised(species.commonName, lang)}
                  lang={lang}
                  heatKey={heatKey}
                  onSelectHeat={showLayer}
                  onNext={mode === "unlimited" ? nextSpecies : newDay ? startToday : undefined}
                  nextLabel={mode === "daily" ? t("newExpedition") : trip ? t("tripNext") : t("playAgain")}
                >
                  {mode === "daily" && dateKey && (
                    <div className="space-y-2 border-t border-rule pt-3">
                      <DailyCommunityStats day={dateKey} score={finished.result.score} lang={lang} />
                      <div className="flex flex-wrap justify-between gap-3 text-[12px] text-ink-500">
                        {!newDay && <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" /> {t("nextExpedition")} {countdown}</span>}
                        {yesterday && (
                          <Link href={localePath(lang, `/species/${yesterday.id}`)} onClick={() => trackGameEvent("yesterday_species_clicked", { species_id: yesterday.id })} className="flex items-center gap-1.5 text-accent-ink underline decoration-rule">
                            <History className="h-3.5 w-3.5" /> {t("yesterdaysSpecies")}: {localised(yesterday.commonName, lang)}
                          </Link>
                        )}
                      </div>
                    </div>
                  )}
                </ResultPanel>
              )}
              {finished && <ConservationCard species={species} lang={lang} />}
            </div>

            <div className="lg:col-start-1 lg:row-start-2">
              <EvidenceBoard
                species={species}
                surveys={surveys}
                finished={finished !== null}
                showHabitat={showHabitat}
                onToggleHabitat={() => setShowHabitat(!showHabitat)}
                habitatFailed={envFailed}
                lang={lang}
              />
            </div>
          </div>
        )}
      </main>

      <StatsModal stats={{ ...stats, currentStreak: liveStreak(stats) }} isOpen={modal === "stats"} onClose={() => setModal(null)} lang={lang} />
      <RulesModal isOpen={modal === "rules"} onClose={() => setModal(null)} lang={lang} />
      <LanguageModal currentLang={lang} onSelectLang={changeLanguage} isOpen={modal === "language"} onClose={() => setModal(null)} />
      <SiteFooter lang={lang} />
    </div>
  );
}

const NO_SIGHTINGS: Array<[number, number]> = [];
