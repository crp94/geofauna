"use client";

import { useCallback, useEffect, useState } from "react";
import type { PlaySpecies } from "../types/species";

/** Loads one species' file on demand, so a round never downloads the whole catalogue. */
export function useSpecies(id: string | null): { species: PlaySpecies | null; failed: boolean; retry: () => void } {
  const [state, setState] = useState<{ id: string; species: PlaySpecies | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    import(`../data/species/${id}.json`).then(
      (module) => !cancelled && setState({ id, species: module.default as PlaySpecies }),
      () => !cancelled && setState({ id, species: null })
    );
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);
  const current = state && state.id === id ? state : null;
  const retry = useCallback(() => {
    setState(null);
    setAttempt((n) => n + 1);
  }, []);
  return { species: current?.species ?? null, failed: current !== null && current.species === null, retry };
}
