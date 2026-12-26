import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "../app/fonts.css";
import "../app/globals.css";
import type { Language } from "../types/species";
import { getTranslation } from "../lib/i18n";
import { SITE_URL, alternatesFor, localePath } from "../lib/locale";

/** The Latin files, which every page uses. The other alphabets in fonts.css load only when a page needs them. */
const PRELOADED_FONTS = [
  "fraunces-italic-latin-87310ee0.woff2",
  "fraunces-latin-9234dcb1.woff2",
  "ibm-plex-mono-400-latin-52de7009.woff2",
  "ibm-plex-mono-500-latin-f17f5194.woff2",
  "ibm-plex-mono-600-latin-5b771639.woff2",
  "source-sans-3-latin-587435ca.woff2",
];

export const viewport: Viewport = {
  themeColor: "#F5F1E6",
  colorScheme: "light",
  width: "device-width",
  initialScale: 1,
};

export function siteMetadata(lang: Language): Metadata {
  const title = getTranslation(lang, "homeMetaTitle");
  const description = getTranslation(lang, "homeMetaDescription");
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: title, template: "%s · GeoFauna" },
    description,
  authors: [{ name: "Carlos Rodríguez-Pardo", url: "https://carlosrodriguezpardo.es" }],
  creator: "Carlos Rodríguez-Pardo",
  publisher: "Carlos Rodríguez-Pardo",
  applicationName: "GeoFauna",
  alternates: alternatesFor(lang, "/"),
  openGraph: {
    type: "website",
    locale: lang,
    url: SITE_URL + localePath(lang, "/"),
    siteName: "GeoFauna",
    title,
    description,
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "GeoFauna" }],
  },
  twitter: { card: "summary_large_image", title, description, creator: "@carlosrodriguezp", images: ["/twitter-image"] },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/brand/geofauna-favicon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/brand/geofauna-favicon.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/brand/geofauna-favicon-192.png",
    shortcut: "/brand/geofauna-favicon-192.png",
  },
  };
}

/** The <html> document. Each language has its own root layout, so `lang` is right before any script runs. */
export function SiteDocument({ lang, children }: { lang: Language; children: React.ReactNode }) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "VideoGame",
    name: "GeoFauna",
    url: SITE_URL + localePath(lang, "/"),
    description: getTranslation(lang, "homeMetaDescription"),
    genre: ["Educational", "Trivia", "Science", "Geography"],
    operatingSystem: "Web Browser",
    applicationCategory: "Game",
    inLanguage: ["en", "es", "it"],
    isAccessibleForFree: true,
    author: {
      "@type": "Person",
      name: "Carlos Rodríguez-Pardo",
      url: "https://carlosrodriguezpardo.es",
    },
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "EUR",
    },
  };
  const websiteJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "GeoFauna",
    url: "https://geofauna.carlosrodriguezpardo.es",
    inLanguage: ["en", "es", "it"],
    description: "An open-source biogeography learning game with transparent range provenance.",
  };

  return (
    <html lang={lang}>
      <head>
        {PRELOADED_FONTS.map((file) => (
          <link key={file} rel="preload" href={`/fonts/${file}`} as="font" type="font/woff2" crossOrigin="anonymous" />
        ))}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
        />
      </head>
      <body className="antialiased bg-paper-base min-h-screen text-ink-900">
        {children}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
