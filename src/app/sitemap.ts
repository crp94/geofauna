import { MetadataRoute } from "next";
import { CATALOGUE } from "../lib/catalogue";
import { LANGUAGES, SITE_URL, alternatesFor, localePath } from "../lib/locale";

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ["/", "/guide", "/archive", ...CATALOGUE.map((s) => `/species/${s.id}`)];
  const translated = pages.flatMap((path) =>
    LANGUAGES.map((lang) => ({
      url: SITE_URL + localePath(lang, path),
      alternates: { languages: alternatesFor(lang, path)!.languages as Record<string, string> },
    }))
  );
  return [...translated, { url: `${SITE_URL}/about` }];
}
