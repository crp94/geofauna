"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BadgeCheck } from "lucide-react";
import type { Language } from "../types/species";
import { PageHeader } from "../components/PageHeader";
import { SiteFooter } from "../components/SiteFooter";
import { CATALOGUE, TRIPS, TRIP_KEYS } from "../lib/catalogue";
import { TranslationKey, fill, getTranslation } from "../lib/i18n";
import { localePath, localised } from "../lib/locale";
import { FieldGuide, getFieldGuide } from "../lib/storage";

export function GuidePage({ lang }: { lang: Language }) {
  const t = (key: TranslationKey) => getTranslation(lang, key);
  const [guide, setGuide] = useState<FieldGuide>({});
  useEffect(() => setGuide(getFieldGuide()), []);
  const found = CATALOGUE.filter((s) => guide[s.id]);
  const missing = CATALOGUE.length - found.length;

  return (
    <div className="min-h-screen bg-paper-base text-ink-900">
      <PageHeader lang={lang} />
      <main className="mx-auto max-w-6xl space-y-10 p-4 sm:p-6">
        <div>
          <h1 className="font-display text-3xl font-semibold sm:text-4xl">{t("guideHeading")}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-700">{t("guideIntro")}</p>
          <p className="mt-3 font-semibold text-accent-ink">{fill(lang, "guideProgress", { n: found.length, total: CATALOGUE.length })}</p>
          <div className="mt-1.5 h-2 max-w-md overflow-hidden rounded-full border border-rule bg-paper-sunken">
            <div className="h-full bg-accent" style={{ width: `${(found.length / CATALOGUE.length) * 100}%` }} />
          </div>
        </div>

        <section>
          <h2 className="font-display text-2xl font-semibold">{t("tripsHeading")}</h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-700">{t("tripsIntro")}</p>
          <ul className="mt-4 divide-y divide-rule border-y border-rule">
            {TRIP_KEYS.map((key) => {
              const done = TRIPS[key].filter((id) => guide[id]).length;
              const complete = done === TRIPS[key].length;
              return (
                <li key={key}>
                  <Link href={`${localePath(lang, "/")}?trip=${key}`} className="group flex min-h-14 items-center gap-4 py-2">
                    <span className="flex-1 font-display text-lg text-ink-900 group-hover:text-accent-ink">{t(`trip_${key}` as TranslationKey)}</span>
                    <span className="flex gap-1" aria-hidden>
                      {TRIPS[key].map((id) => (
                        <span key={id} className={`hidden h-2.5 w-2.5 rounded-full border sm:block ${guide[id] ? "border-accent bg-accent" : "border-rule-strong"}`} />
                      ))}
                    </span>
                    <span className="w-12 text-right font-mono text-sm text-ink-700">{done}/{TRIPS[key].length}</span>
                    <span className="flex w-28 items-center justify-end gap-1 text-sm font-semibold text-accent-ink">
                      {complete ? <BadgeCheck className="h-4 w-4" /> : null}
                      {t(complete ? "tripAgain" : done ? "tripContinue" : "tripStart")} <ArrowRight className="h-4 w-4" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {found.map((s) => (
            <li key={s.id}>
              <Link href={localePath(lang, `/species/${s.id}`)} className="group block">
                <span className="relative block aspect-square overflow-hidden rounded border border-rule-strong bg-paper-sunken">
                  <Image src={s.image.url} alt="" fill sizes="(max-width: 640px) 50vw, 180px" className="object-cover" />
                </span>
                <span className="mt-1 block text-sm font-semibold leading-tight group-hover:text-accent-ink">{localised(s.commonName, lang)}</span>
                {guide[s.id].best !== null && (
                  <span className="text-[12px] text-ink-500">{fill(lang, "guideBest", { score: guide[s.id].best! })} ({guide[s.id].grade})</span>
                )}
              </Link>
            </li>
          ))}
          {missing > 0 && (
            <li className="flex aspect-square flex-col items-center justify-center rounded border border-dashed border-rule-strong text-center text-ink-500">
              <span className="font-display text-3xl">+{missing}</span>
              <span className="text-[12px]">{t("guideUndiscovered")}</span>
            </li>
          )}
        </ul>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
