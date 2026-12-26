import type { Metadata } from "next";
import type { Language } from "../types/species";
import { TranslationKey, getTranslation } from "../lib/i18n";
import { SITE_URL, alternatesFor, localePath } from "../lib/locale";

/** Metadata for a plain page that exists in every language. */
export function pageMetadata(lang: Language, path: string, titleKey: TranslationKey, descriptionKey: TranslationKey): Metadata {
  const title = getTranslation(lang, titleKey);
  const description = getTranslation(lang, descriptionKey);
  return {
    title,
    description,
    alternates: alternatesFor(lang, path),
    openGraph: {
      type: "website",
      siteName: "GeoFauna",
      locale: lang,
      url: SITE_URL + localePath(lang, path),
      title,
      description,
      images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "GeoFauna" }],
    },
  };
}
