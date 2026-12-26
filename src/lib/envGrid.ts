import envMeta from "../data/env-grid.json";
import { TOTAL_CELLS } from "./maskCompression";

export type EnvLayerKey =
  | "temperature"
  | "precipitation"
  | "elevation"
  | "vegetation"
  | "footprint"
  | "seaTemperature"
  | "depth"
  | "chlorophyll";

export interface EnvLayerMeta {
  key: EnvLayerKey;
  realm: "land" | "sea";
  variable: string;
  units: string;
  min: number;
  max: number;
  log: boolean;
}

export const ENV_LAYERS = envMeta.layers as EnvLayerMeta[];
export const ENV_YEARS = envMeta.years as [number, number];

export function envLayer(key: EnvLayerKey): EnvLayerMeta {
  return ENV_LAYERS[envLayerIndex(key)];
}

export function envLayerIndex(key: EnvLayerKey): number {
  return ENV_LAYERS.findIndex((layer) => layer.key === key);
}

/** One layer's 360x180 plane of quantised values; 0 means no data. */
export function envPlane(bytes: Uint8Array, key: EnvLayerKey): Uint8Array {
  const start = envLayerIndex(key) * TOTAL_CELLS;
  return bytes.subarray(start, start + TOTAL_CELLS);
}

/** Quantised 1..255 back to physical units. */
export function dequantise(meta: EnvLayerMeta, q: number): number {
  const t = (q - 1) / 254;
  if (meta.log) {
    const lo = Math.log10(meta.min);
    return 10 ** (lo + t * (Math.log10(meta.max) - lo));
  }
  return meta.min + t * (meta.max - meta.min);
}

/** Rounds to a precision that suits the layer, so clues read as field notes rather than instrument output. */
export function roundEnv(key: EnvLayerKey, value: number): number {
  switch (key) {
    case "temperature":
    case "seaTemperature":
    case "footprint":
      return Math.round(value);
    case "precipitation":
    case "elevation":
    case "depth":
      return value >= 1000 ? Math.round(value / 100) * 100 : Math.round(value / 50) * 50;
    case "vegetation":
      return Math.round(value * 20) / 20;
    case "chlorophyll":
      return value >= 1 ? Math.round(value * 10) / 10 : Math.round(value * 100) / 100;
  }
}

export interface HabitatBand {
  key: EnvLayerKey;
  /** Quantised limits, inclusive. */
  q: [number, number];
  /** Rounded physical limits, for display. */
  range: [number, number];
}

/** Cells inside `realmMask` where every band matches. */
export function habitatMatch(bytes: Uint8Array, bands: HabitatBand[], realmMask: Uint8Array): Uint8Array {
  const out = new Uint8Array(realmMask);
  for (const band of bands) {
    const plane = envPlane(bytes, band.key);
    for (let i = 0; i < TOTAL_CELLS; i++) {
      if (out[i] && (plane[i] < band.q[0] || plane[i] > band.q[1])) out[i] = 0;
    }
  }
  return out;
}

let gridPromise: Promise<Uint8Array> | null = null;

/** Fetches the packed grid once per page; a failed fetch can be retried. */
export function loadEnvGrid(): Promise<Uint8Array> {
  if (!gridPromise) {
    gridPromise = fetch("/data/env-grid.bin")
      .then((response) => {
        if (!response.ok) throw new Error(`env grid ${response.status}`);
        return response.arrayBuffer();
      })
      .then((buffer) => new Uint8Array(buffer))
      .catch((error) => {
        gridPromise = null;
        throw error;
      });
  }
  return gridPromise;
}
