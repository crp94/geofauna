import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { Language } from "../types/species";
import { getTranslation } from "../lib/i18n";
import { localePath } from "../lib/locale";

/** Slim header for every page that is not the game. */
export function PageHeader({ lang }: { lang: Language }) {
  const item = "flex min-h-10 items-center gap-2 text-sm font-semibold text-ink-700 hover:text-ink-900";
  return (
    <header className="sticky top-0 z-40 border-b border-rule-strong bg-paper-raised/95 px-4 backdrop-blur sm:px-6">
      <nav className="mx-auto flex max-w-6xl items-center justify-between gap-4 py-1.5">
        <Link href={localePath(lang, "/")} className={item}>
          <ArrowLeft className="h-4 w-4 text-accent" /> {getTranslation(lang, "backToGame")}
        </Link>
        <span className="flex gap-5">
          <Link href={localePath(lang, "/guide")} className={item}>{getTranslation(lang, "fieldGuide")}</Link>
          <Link href={localePath(lang, "/archive")} className={item}>{getTranslation(lang, "archive")}</Link>
        </span>
      </nav>
    </header>
  );
}
