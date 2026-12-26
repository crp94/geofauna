import type { Metadata } from "next";
import type { Language, LocalizedString } from "../types/species";

export const SITE_URL = "https://geofauna.carlosrodriguezpardo.es";
export const LANGUAGES: Language[] = ["en", "es", "it"];

/** English lives at the root; Spanish and Italian under their own prefix. `path` starts with "/". */
export function localePath(lang: Language, path: string): string {
  if (lang === "en") return path;
  return path === "/" ? `/${lang}` : `/${lang}${path}`;
}

/** Canonical and hreflang links for a page that exists in every language. */
export function alternatesFor(lang: Language, path: string): Metadata["alternates"] {
  const url = (l: Language) => SITE_URL + localePath(l, path);
  return { canonical: url(lang), languages: { en: url("en"), es: url("es"), it: url("it"), "x-default": url("en") } };
}

export function localised(text: LocalizedString, lang: Language): string {
  return text[lang] || text.en;
}

export function formatNumber(value: number, lang: Language): string {
  return value.toLocaleString(lang === "en" ? "en-GB" : lang === "es" ? "es-ES" : "it-IT", { maximumFractionDigits: 2 });
}
