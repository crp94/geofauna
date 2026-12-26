import type { EnvLayerKey, HabitatBand } from "../lib/envGrid";

export type IUCNStatus = "LC" | "NT" | "VU" | "EN" | "CR" | "EW" | "EX";

export type TaxonClass =
  | "Mammalia"
  | "Aves"
  | "Reptilia"
  | "Amphibia"
  | "Actinopterygii"
  | "Chondrichthyes"
  | "Insecta";

export type HabitatRealm = "Terrestrial" | "Marine" | "Freshwater" | "Coastal";

export type DifficultyTier = "iconic" | "regional" | "endemic";

export type Language = "en" | "es" | "it";

export type LocalizedString = {
  en: string;
  es: string;
  it: string;
};

export type PopulationHistoryPoint = {
  year: number;
  estimate: number;
  label?: string;
};

export type KeyThreat = {
  threat: string;
  /** Localised heading, added by the play-data build. */
  label?: LocalizedString;
  impact: "high" | "medium" | "low";
  description: LocalizedString;
};

export type SpeciesImage = {
  url: string;
  photographer: string;
  license: string;
  sourceUrl: string;
  alt: string;
};

export type SpeciesRange = {
  bounds: [minLon: number, minLat: number, maxLon: number, maxLat: number];
  gridDimensions: [width: number, height: number]; // e.g. [360, 180]
  rleMask: string; // Run-Length Encoded 0s and 1s on 360x180 grid
  areaApproxKm2: number;
  nativeContinents: string[];
  nativeBiomes: LocalizedString[];
  elevationRange?: string;
  provenance: RangeProvenance;
  evidence?: RangeEvidence;
};

/**
 * A range mask must say what it represents. A coarse learning extent is useful
 * for play, but must never be presented as an assessor-produced occurrence map.
 */
export type RangeProvenance = {
  method: "editorial-coarse-extent" | "authoritative-range-polygon" | "gbif-occurrence-derived";
  confidence: "learning" | "authoritative" | "occurrence-derived";
  sourceName: string;
  sourceUrl: string;
  resolution: string;
  version: string;
  retrievedAt?: string;
  parameters?: Record<string, string | number>;
  citation?: string;
  gbifDownloadDoi?: string;
};

export type RangeEvidence = {
  sourceName: string;
  sourceUrl: string;
  retrievedAt: string;
  recordCount: number;
  occupiedCellCount: number;
  occupiedCellsInsideLearningExtent: number;
  licenseSummary: string;
  methodology: string;
  datasets: Array<{
    key: string;
    title: string;
    license: string;
    publisherKey?: string;
  }>;
};

export type HistoricalRangeContraction = {
  percentageLoss?: number; // e.g. 85 means 85% range lost
  description: LocalizedString;
};

export type Species = {
  id: string;
  commonName: LocalizedString;
  scientificName: string;
  taxonClass: TaxonClass;
  order: string;
  family: string;
  realm: HabitatRealm;
  difficulty: DifficultyTier;
  iucnStatus: IUCNStatus;
  iucnCriteria?: string;
  populationTrend: "increasing" | "stable" | "decreasing" | "unknown";
  populationEstimate: string;
  populationHistory: PopulationHistoryPoint[];
  climateVulnerability: LocalizedString;
  keyThreats: KeyThreat[];
  diet: LocalizedString;
  keystoneRole?: LocalizedString;
  conservationActions?: LocalizedString;
  historicalContraction?: HistoricalRangeContraction;
  clues: LocalizedString[];
  image: SpeciesImage;
  range: SpeciesRange;
  gbifTaxonKey?: number;
  gbifOccurrenceCount?: number;
  gbifUrl?: string;
  inaturalistTaxonId?: number;
  inaturalistObservationCount?: number;
  inaturalistUrl?: string;
};

/** What changes just beyond one side of the range: a barrier, a measured layer, or nothing clear. */
export type EdgeNote = {
  side: "north" | "east" | "south" | "west";
  kind: "sea" | "land" | "leavesCoast" | "layer" | "none";
  layer?: EnvLayerKey;
  from?: number;
  to?: number;
};

/** A species as the game loads it: catalogue entry plus evidence for the surveys and the reveal. */
export type PlaySpecies = Omit<Species, "populationHistory" | "populationEstimate" | "historicalContraction"> & {
  habitat: HabitatBand[];
  /** Cell centres holding openly licensed GBIF records inside the playable extent. */
  sightings: Array<[lon: number, lat: number]>;
  edges: EdgeNote[];
};

/** The light catalogue entry used by lists; carries no range. */
export type SpeciesSummary = Pick<
  Species,
  "id" | "commonName" | "scientificName" | "taxonClass" | "order" | "realm" | "difficulty" | "iucnStatus"
> & { image: Pick<SpeciesImage, "url" | "alt"> };

export type ScoreResult = {
  score: number; // 0 - 1000
  grade: "S" | "A" | "B" | "C" | "D";
  iou: number; // 0 - 100%
  dice: number; // 0 - 100%
  precision: number; // 0 - 100%
  recall: number; // 0 - 100%
  proximityBonus: number; // 0 - 100
  meanMissDistanceKm: number;
  rangeAreaRatio: number;
  truePositiveAreaKm2: number;
  falsePositiveAreaKm2: number;
  falseNegativeAreaKm2: number;
  /** 2 = distance-tolerant scoring over up to three surveys. Absent on results stored before that. */
  scoringVersion?: 2;
  /** Accuracy of each survey, 0 - 1000, in the order they were filed. */
  surveyScores?: number[];
};

export type GameMode = "daily" | "unlimited";

export type DailyProgress = {
  dayNumber: number;
  dateKey: string; // YYYY-MM-DD
  speciesId: string;
  completed: boolean;
  scoreResult?: ScoreResult;
  drawnMaskRle?: string;
  timestamp: number;
};

export type GameStats = {
  gamesPlayed: number;
  gamesCompleted: number;
  currentStreak: number;
  maxStreak: number;
  averageScore: number;
  gradeCounts: Record<"S" | "A" | "B" | "C" | "D", number>;
  dailyHistory: Record<string, DailyProgress>;
  practiceGames?: number;
  practiceAverageScore?: number;
  /** Results filed before scoring version 2, kept apart because the numbers are not comparable. */
  legacy?: { gamesCompleted: number; averageScore: number; gradeCounts: Record<"S" | "A" | "B" | "C" | "D", number> };
  scoringVersion?: 2;
};
