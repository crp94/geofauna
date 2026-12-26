import { DailyProgress, GameStats, Language, ScoreResult } from "../types/species";
import { toLocalDateKey } from "./dailySchedule";
import type { Survey } from "./survey";

// v2: date keys switched from UTC (toISOString) to local-calendar dates.
// Bumping the storage key gives every player a clean, consistent reset
// instead of silently corrupting streak continuity for players whose
// local date differed from UTC at their usual play time.
const STATS_KEY = "geofauna_stats_v2";
const LANG_KEY = "geofauna_lang_v1";

/** Storage can be full or blocked; the round must go on either way. */
function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

/** The language the player last chose, or null if they never chose one. */
export function getStoredLanguage(): Language | null {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    return saved === "es" || saved === "it" || saved === "en" ? saved : null;
  } catch {
    return null;
  }
}

export function setStoredLanguage(lang: Language): void {
  write(LANG_KEY, lang);
}

/** SSR-safe empty stats. Use as the initial React state so the first client
 * render matches the server HTML; hydrate real localStorage values in an
 * effect (reading localStorage in a useState initializer causes hydration
 * mismatches once a streak exists). */
export function getDefaultStats(): GameStats {
  return {
    gamesPlayed: 0,
    gamesCompleted: 0,
    currentStreak: 0,
    maxStreak: 0,
    averageScore: 0,
    gradeCounts: { S: 0, A: 0, B: 0, C: 0, D: 0 },
    dailyHistory: {},
  };
}

/**
 * Scoring changed with version 2. Streaks, games played and daily history carry
 * on; the old average and grades move to `legacy` instead of being mixed with
 * numbers that mean something else.
 */
export function upgradeStats(stats: GameStats): GameStats {
  if (stats.scoringVersion === 2) return stats;
  const { averageScore, gradeCounts, gamesCompleted } = stats;
  return {
    ...stats,
    scoringVersion: 2,
    legacy: gamesCompleted > 0 ? { gamesCompleted, averageScore, gradeCounts } : undefined,
    averageScore: 0,
    gradeCounts: getDefaultStats().gradeCounts,
    practiceGames: undefined,
    practiceAverageScore: undefined,
  };
}

export function getStoredStats(): GameStats {
  const defaultStats = getDefaultStats();

  if (typeof window === "undefined") return defaultStats;

  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return defaultStats;
    return upgradeStats({ ...defaultStats, ...JSON.parse(raw) });
  } catch {
    return defaultStats;
  }
}

function yesterdayLocalDateKey(from: Date = new Date()): string {
  const yesterday = new Date(from.getFullYear(), from.getMonth(), from.getDate() - 1);
  return toLocalDateKey(yesterday);
}

/** The streak to show: a stored streak has lapsed once a whole day was missed. */
export function liveStreak(stats: GameStats, now: Date = new Date()): number {
  const alive = [toLocalDateKey(now), yesterdayLocalDateKey(now)].some((day) => stats.dailyHistory[day]?.completed);
  return alive ? stats.currentStreak : 0;
}

export function recordGameResult(
  dateKey: string,
  speciesId: string,
  scoreResult: ScoreResult,
  drawnMaskRle?: string,
  isDaily: boolean = true
): GameStats {
  const stats = getStoredStats();
  // A second tab, or a reload at the wrong moment, must not count a day twice.
  if (isDaily && stats.dailyHistory[dateKey]?.completed) return stats;

  // Read before the history below changes: a first guide is built from that history.
  const guide = getFieldGuide();

  // Update main counters for ALL completed games (daily AND unlimited)
  stats.gamesPlayed += 1;
  stats.gamesCompleted += 1;
  stats.gradeCounts[scoreResult.grade] = (stats.gradeCounts[scoreResult.grade] || 0) + 1;

  // Recalculate average score
  const counted = stats.gamesCompleted - (stats.legacy?.gamesCompleted ?? 0);
  stats.averageScore = Math.round((stats.averageScore * (counted - 1) + scoreResult.score) / counted);

  // Unlimited-mode ("practice") plays get supplementary tracking
  if (!isDaily) {
    const previousPracticeGames = stats.practiceGames ?? 0;
    const previousPracticeAverage = stats.practiceAverageScore ?? 0;
    const practiceGames = previousPracticeGames + 1;
    const totalPracticeScore = previousPracticeAverage * previousPracticeGames + scoreResult.score;

    stats.practiceGames = practiceGames;
    stats.practiceAverageScore = Math.round(totalPracticeScore / practiceGames);
  }

  // Only daily plays update streak and daily history
  if (isDaily) {
    const [y, m, d] = dateKey.split("-").map(Number);
    const referenceDate = new Date(y, m - 1, d);
    const yesterday = yesterdayLocalDateKey(referenceDate);

    if (stats.dailyHistory[yesterday]?.completed) {
      stats.currentStreak += 1;
    } else {
      stats.currentStreak = 1;
    }
    stats.maxStreak = Math.max(stats.maxStreak, stats.currentStreak);

    stats.dailyHistory[dateKey] = {
      dayNumber: Object.keys(stats.dailyHistory).length + 1,
      dateKey,
      speciesId,
      completed: true,
      scoreResult,
      drawnMaskRle,
      timestamp: Date.now(),
    };
  }

  write(STATS_KEY, JSON.stringify(stats));
  addToGuide(guide, speciesId, scoreResult, Date.now());
  write(GUIDE_KEY, JSON.stringify(guide));

  return stats;
}

export function getDailyProgress(dateKey: string): DailyProgress | null {
  const stats = getStoredStats();
  return stats.dailyHistory[dateKey] || null;
}

// --- Expedition in progress -------------------------------------------------
// Filed surveys are kept, so reloading the page cannot win back a survey.

const ROUND_KEY = "geofauna_round_v1";

export interface StoredRound {
  dateKey: string;
  speciesId: string;
  surveys: Survey[];
  maskRle: string;
}

export function getStoredRound(dateKey: string, speciesId: string): StoredRound | null {
  try {
    const round = JSON.parse(localStorage.getItem(ROUND_KEY) ?? "null") as StoredRound | null;
    return round && round.dateKey === dateKey && round.speciesId === speciesId && Array.isArray(round.surveys) ? round : null;
  } catch {
    return null;
  }
}

export function storeRound(round: StoredRound): void {
  write(ROUND_KEY, JSON.stringify(round));
}

// --- Field guide --------------------------------------------------------------

const GUIDE_KEY = "geofauna_guide_v1";

export interface GuideEntry {
  /** Null while the only results come from the scoring before version 2, which is not comparable. */
  best: number | null;
  grade: ScoreResult["grade"] | null;
  plays: number;
  firstSeen: number;
}
export type FieldGuide = Record<string, GuideEntry>;

/** The player's collection. The first call builds it from the daily history they already have. */
export function getFieldGuide(): FieldGuide {
  try {
    const raw = localStorage.getItem(GUIDE_KEY);
    if (raw) return JSON.parse(raw) as FieldGuide;
  } catch {
    return {};
  }
  const guide: FieldGuide = {};
  for (const day of Object.values(getStoredStats().dailyHistory)) {
    if (day.completed && day.scoreResult) addToGuide(guide, day.speciesId, day.scoreResult, day.timestamp);
  }
  return guide;
}

function addToGuide(guide: FieldGuide, speciesId: string, result: ScoreResult, when: number): void {
  const entry = guide[speciesId];
  const isBest = result.scoringVersion === 2 && result.score >= (entry?.best ?? 0);
  guide[speciesId] = {
    best: isBest ? result.score : entry?.best ?? null,
    grade: isBest ? result.grade : entry?.grade ?? null,
    plays: (entry?.plays ?? 0) + 1,
    firstSeen: Math.min(entry?.firstSeen ?? when, when),
  };
}
