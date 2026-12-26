"use client";

import React, { useState } from "react";
import Image from "next/image";
import { ChevronDown } from "lucide-react";
import type { Language, PlaySpecies } from "../types/species";
import { TranslationKey, fill, getTranslation } from "../lib/i18n";
import { localised } from "../lib/locale";
import { trackGameEvent } from "../lib/analytics";

const DIFFICULTY_KEY: Record<PlaySpecies["difficulty"], TranslationKey> = {
  iconic: "difficultyIconic",
  regional: "difficultyRegional",
  endemic: "difficultyEndemic",
};
const REALM_KEY: Record<PlaySpecies["realm"], TranslationKey> = {
  Terrestrial: "realmTerrestrial",
  Marine: "realmMarine",
  Freshwater: "realmFreshwater",
  Coastal: "realmCoastal",
};

/** Photo, name and field notes. A slim strip above the map on phones, a side column on wide screens. */
export function SpeciesCard({ species, lang }: { species: PlaySpecies; lang: Language }) {
  const [open, setOpen] = useState(false);
  const name = localised(species.commonName, lang);
  const [first, ...others] = species.clues.map((clue) => localised(clue, lang));
  const credit = (
    <a
      href={species.image.sourceUrl}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackGameEvent("attribution_opened", { species_id: species.id })}
      className="text-[12px] text-ink-500 underline decoration-rule hover:text-ink-900"
    >
      {fill(lang, "photoBy", { name: species.image.photographer, license: species.image.license })}
    </a>
  );

  return (
    <section className="rounded-lg border border-rule-strong bg-paper-raised p-2.5 shadow-paper lg:p-4">
      <div className="flex gap-3 lg:block">
        <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded border border-rule-strong bg-paper-sunken lg:h-auto lg:w-full lg:aspect-[4/3]">
          <Image src={species.image.url} alt={lang === "en" ? species.image.alt || name : name} fill sizes="(max-width: 1023px) 96px, 320px" className="object-cover" priority />
        </div>
        <div className="min-w-0 flex-1">
          <div className="hidden pt-1 lg:block">{credit}</div>
          <h1 className="font-display text-xl font-semibold leading-tight text-ink-900 lg:mt-2 lg:text-3xl">{name}</h1>
          <p className="font-display text-sm italic text-accent-ink lg:text-base">{species.scientificName}</p>
          <p className="mt-1 text-[12px] text-ink-500">
            {getTranslation(lang, REALM_KEY[species.realm])} · {getTranslation(lang, DIFFICULTY_KEY[species.difficulty])}
          </p>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="mt-1 inline-flex min-h-6 items-center gap-1 text-[12px] font-semibold text-accent-ink lg:hidden"
          >
            {getTranslation(lang, "moreNotes")}
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        </div>
      </div>
      <p className={`mt-2 text-sm leading-relaxed text-ink-700 lg:mt-3 lg:line-clamp-none ${open ? "" : "line-clamp-2"}`}>{first}</p>
      <div className={`${open ? "block" : "hidden"} lg:block`}>
        {others.map((clue) => (
          <p key={clue} className="mt-2 border-t border-rule pt-2 text-sm leading-relaxed text-ink-700">
            {clue}
          </p>
        ))}
        <div className="mt-2 lg:hidden">{credit}</div>
      </div>
    </section>
  );
}
