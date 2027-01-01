import React from "react";
import Link from "next/link";
import type { Language } from "../types/species";
import { getTranslation } from "../lib/i18n";
import { localePath } from "../lib/locale";
import { LanguageLink } from "./LanguageLink";

const link = "text-accent-ink underline decoration-rule hover:text-accent";

function External({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={link}>
      {children}
    </a>
  );
}

export function SiteFooter({ lang }: { lang: Language }) {
  const t = (key: Parameters<typeof getTranslation>[1]) => getTranslation(lang, key);
  return (
    <footer className="mt-10 border-t border-rule-strong px-4 py-8 text-center text-[12px] leading-relaxed text-ink-500">
      <div className="mx-auto max-w-6xl space-y-3">
        <p className="font-display text-sm text-ink-700">{t("footerTitle")}</p>
        <p>
          {t("footerSources")} <External href="https://www.gbif.org">GBIF</External>, <External href="https://www.inaturalist.org">iNaturalist</External>,{" "}
          <External href="https://www.iucnredlist.org">IUCN Red List</External>, <External href="https://www.naturalearthdata.com">Natural Earth</External>,{" "}
          <External href="https://commons.wikimedia.org">Wikimedia Commons</External>. {t("footerEnv")}{" "}
          <External href="https://doi.org/10.1038/s41597-026-07913-w">WorldTensor</External>.
        </p>
        <p className="flex flex-wrap justify-center gap-x-4 gap-y-1">
          <Link href={localePath(lang, "/archive")} className={link}>{t("catalogTitle")}</Link>
          <Link href={localePath(lang, "/guide")} className={link}>{t("fieldGuide")}</Link>
          <Link href="/about" hrefLang="en" className={link}>{t("about")}</Link>
          <LanguageLink to="en" className={link}>English</LanguageLink>
          <LanguageLink to="es" className={link}>Español</LanguageLink>
          <LanguageLink to="it" className={link}>Italiano</LanguageLink>
        </p>
        <p className="flex flex-wrap justify-center gap-x-4 gap-y-1">
          <span className="font-semibold">{t("moreGames")}</span>
          <External href="https://architectle.carlosrodriguezpardo.es">Architectle</External>
          <External href="https://cityle.carlosrodriguezpardo.es">Cityle</External>
          <External href="https://climatle.carlosrodriguezpardo.es">Climatle</External>
          <External href="https://phackle.carlosrodriguezpardo.es">P-hackle</External>
          <External href="https://slice.carlosrodriguezpardo.es">Slice</External>
          <External href="https://tileable.carlosrodriguezpardo.es">Tileable</External>
          <External href="https://atletixi.carlosrodriguezpardo.es">Partido a Partido</External>
        </p>
        <p className="flex justify-center gap-4">
          <External href="https://carlosrodriguezpardo.es">Carlos Rodríguez-Pardo</External>
          <External href="https://github.com/crp94/geofauna">{t("footerSource")}</External>
        </p>
      </div>
    </footer>
  );
}
