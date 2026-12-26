"use client";

import React from "react";
import type { Language } from "../types/species";
import { localePath } from "../lib/locale";
import { setStoredLanguage } from "../lib/storage";

/** Goes to the game in another language and remembers it, or "/" would send the player back to the old one. */
export function LanguageLink({ to, className, children }: { to: Language; className?: string; children: React.ReactNode }) {
  return (
    <a href={localePath(to, "/")} hrefLang={to} lang={to} className={className} onClick={() => setStoredLanguage(to)}>
      {children}
    </a>
  );
}
