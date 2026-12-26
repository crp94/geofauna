import React from "react";
import fs from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Play } from "lucide-react";
import type { Language, PlaySpecies } from "../types/species";
import { ConservationCard } from "../components/ConservationCard";
import { PageHeader } from "../components/PageHeader";
import { EdgeList } from "../components/ResultPanel";
import { SiteFooter } from "../components/SiteFooter";
import { TrackedPlayLink } from "../components/TrackedPlayLink";
import { CATALOGUE } from "../lib/catalogue";
import { ENV_YEARS } from "../lib/envGrid";
import { bandText, layerName } from "../lib/evidenceText";
import { TranslationKey, fill, getTranslation } from "../lib/i18n";
import { SITE_URL, alternatesFor, formatNumber, localePath, localised } from "../lib/locale";

export const speciesParams = () => CATALOGUE.map((s) => ({ slug: s.id }));

/** Read at build time only: every species page is static. */
function load(slug: string): PlaySpecies | null {
  if (!CATALOGUE.some((s) => s.id === slug)) return null;
  return JSON.parse(fs.readFileSync(path.join(process.cwd(), "src/data/species", `${slug}.json`), "utf8")) as PlaySpecies;
}

export function speciesMetadata(slug: string, lang: Language): Metadata {
  const species = load(slug);
  if (!species) return {};
  const values = { name: localised(species.commonName, lang), latin: species.scientificName };
  const title = fill(lang, "speciesMetaTitle", values);
  const description = fill(lang, "speciesMetaDescription", values);
  const image = { url: `/ranges/${slug}.png`, width: 1200, height: 630, alt: fill(lang, "speciesMapAlt", values) };
  return {
    title,
    description,
    alternates: alternatesFor(lang, `/species/${slug}`),
    openGraph: { title, description, url: SITE_URL + localePath(lang, `/species/${slug}`), type: "article", siteName: "GeoFauna", locale: lang, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
  };
}

export function SpeciesView({ slug, lang }: { slug: string; lang: Language }) {
  const species = load(slug);
  if (!species) notFound();
  const t = (key: TranslationKey) => getTranslation(lang, key);
  const name = localised(species.commonName, lang);
  const area = species.range.areaApproxKm2;
  const position = CATALOGUE.findIndex((s) => s.id === slug);
  const sameClass = CATALOGUE.filter((s) => s.id !== slug && s.taxonClass === species.taxonClass);
  const others = sameClass.length >= 4 ? sameClass : CATALOGUE.filter((s) => s.id !== slug);
  const related = Array.from({ length: 4 }, (_, i) => others[(position + i) % others.length]);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Taxon",
    name: species.scientificName,
    alternateName: name,
    taxonRank: "species",
    url: SITE_URL + localePath(lang, `/species/${slug}`),
    image: `${SITE_URL}/ranges/${slug}.png`,
    sameAs: [species.gbifUrl, species.inaturalistUrl].filter(Boolean),
  };

  return (
    <div className="min-h-screen bg-paper-base text-ink-900">
      <PageHeader lang={lang} />
      <main className="mx-auto max-w-5xl space-y-8 p-4 sm:p-6">
        <div className="grid gap-6 md:grid-cols-[2fr_3fr]">
          <figure>
            <div className="relative aspect-[4/3] overflow-hidden rounded border border-rule-strong bg-paper-sunken">
              <Image src={species.image.url} alt={lang === "en" ? species.image.alt || name : name} fill sizes="(max-width: 768px) 100vw, 400px" className="object-cover" priority />
            </div>
            <figcaption className="mt-1 text-[12px] text-ink-500">
              <a href={species.image.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline decoration-rule">
                {fill(lang, "photoBy", { name: species.image.photographer, license: species.image.license })}
              </a>
            </figcaption>
          </figure>
          <div>
            <h1 className="font-display text-4xl font-semibold tracking-tight">{name}</h1>
            <p className="font-display text-lg italic text-accent-ink">{species.scientificName}</p>
            <p className="mt-1 text-sm text-ink-500">{species.order} · {species.family}</p>
            <ul className="mt-4 space-y-2 text-sm leading-relaxed text-ink-700">
              {species.clues.map((clue) => <li key={clue.en}>{localised(clue, lang)}</li>)}
            </ul>
            <TrackedPlayLink href={`${localePath(lang, "/")}?species=${slug}`} speciesId={slug} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-paper-raised hover:bg-accent-ink">
              <Play className="h-4 w-4" /> {t("playThisSpecies")}
            </TrackedPlayLink>
          </div>
        </div>

        <section>
          <h2 className="font-display text-2xl font-semibold">{t("speciesMapHeading")}</h2>
          <Image src={`/ranges/${slug}.png`} alt={fill(lang, "speciesMapAlt", { name })} width={1200} height={630} className="mt-3 h-auto w-full rounded border border-rule-strong" />
          <p className="mt-2 text-sm text-ink-700">
            {area >= 1e6
              ? fill(lang, "speciesArea", { area: formatNumber(Math.round(area / 1e5) / 10, lang) })
              : fill(lang, "speciesAreaSmall", { area: formatNumber(Number(area.toPrecision(2)), lang) })}
            . {t("learningRangeBody")}{" "}
            <a href={species.range.provenance.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent-ink underline decoration-rule">
              {t("inspectGbif")} <ExternalLink className="h-3 w-3" />
            </a>
          </p>
        </section>

        <div className="grid gap-8 md:grid-cols-2">
          <section>
            <h2 className="font-display text-2xl font-semibold">{t("habitatTitle")}</h2>
            <p className="mt-1 text-sm text-ink-500">{t("habitatBody")}</p>
            <dl className="mt-3 divide-y divide-rule text-sm">
              {species.habitat.map((band) => (
                <div key={band.key} className="flex justify-between gap-4 py-1.5">
                  <dt>{layerName(band.key, lang)}</dt>
                  <dd className="font-semibold">{bandText(band, lang)}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-[12px] text-ink-500">{fill(lang, "envSource", { years: ENV_YEARS.join("–") })}</p>
          </section>
          <section>
            <h2 className="font-display text-2xl font-semibold">{t("edgeTitle")}</h2>
            <p className="mt-1 text-sm text-ink-500">{t("edgeIntro")}</p>
            <EdgeList edges={species.edges} lang={lang} />
            <p className="mt-3 text-[12px] leading-relaxed text-ink-500">{t("edgeCaveat")}</p>
          </section>
        </div>

        <ConservationCard species={species} lang={lang} />

        <section className="text-sm leading-relaxed text-ink-700">
          <h2 className="font-display text-2xl font-semibold text-ink-900">{t("provenanceTitle")}</h2>
          <p className="mt-2">{t("provenanceBody")} {species.range.provenance.sourceName} · {species.range.provenance.resolution}.</p>
          <p className="mt-2 text-[12px] text-ink-500">{species.range.provenance.citation}. {species.range.provenance.parameters?.licenseDisclosure}</p>
          {species.range.evidence && species.range.evidence.datasets.length > 0 && (
            <details className="mt-3 text-[12px]">
              <summary className="cursor-pointer font-semibold">{t("retainedDatasets")} ({species.range.evidence.datasets.length})</summary>
              <ul className="mt-2 space-y-1">
                {species.range.evidence.datasets.map((dataset) => (
                  <li key={dataset.key}>
                    <a href={`https://www.gbif.org/dataset/${dataset.key}`} target="_blank" rel="noopener noreferrer" className="hover:underline">{dataset.title} ({dataset.license})</a>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        <section>
          <h2 className="font-display text-2xl font-semibold">{t("speciesRelated")}</h2>
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {related.map((s) => (
              <li key={s.id}>
                <Link href={localePath(lang, `/species/${s.id}`)} className="group block text-sm font-semibold">
                  <span className="relative mb-1 block aspect-[4/3] overflow-hidden rounded border border-rule-strong bg-paper-sunken">
                    <Image src={s.image.url} alt="" fill sizes="(max-width: 640px) 50vw, 240px" className="object-cover" />
                  </span>
                  <span className="group-hover:text-accent-ink">{localised(s.commonName, lang)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <SiteFooter lang={lang} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
    </div>
  );
}
