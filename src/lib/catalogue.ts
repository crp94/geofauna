import speciesIndex from "../data/species-index.json";
import tripData from "../data/trips.json";
import type { SpeciesSummary, TaxonClass } from "../types/species";

export const CATALOGUE = speciesIndex as unknown as SpeciesSummary[];
export type TripKey = keyof typeof tripData;
export const TRIPS = tripData as Record<TripKey, string[]>;
export const TRIP_KEYS = Object.keys(tripData) as TripKey[];

export type TaxonFilter = TaxonClass | "Fish" | "all";

export function matchesTaxon(taxon: TaxonClass, filter: TaxonFilter): boolean {
  if (filter === "all") return true;
  if (filter === "Fish") return taxon === "Actinopterygii" || taxon === "Chondrichthyes";
  return taxon === filter;
}

/** The next stop of a trip: the first one not yet in the guide after `current`, or simply the next one. */
export function nextStop(trip: TripKey, found: (id: string) => boolean, current: string | null): string {
  const stops = TRIPS[trip];
  const from = current ? stops.indexOf(current) + 1 : 0;
  const order = stops.map((_, i) => stops[(from + i) % stops.length]).filter((id) => id !== current);
  return order.find((id) => !found(id)) ?? order[0];
}
