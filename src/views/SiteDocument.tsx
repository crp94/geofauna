import type { Metadata, Viewport } from "next";
import { Fraunces, Source_Sans_3, IBM_Plex_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "../app/globals.css";
import type { Language } from "../types/species";
import { getTranslation } from "../lib/i18n";
import { SITE_URL, alternatesFor, localePath } from "../lib/locale";

const fraunces = Fraunces({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-display",
  display: "swap",
});

const sourceSans = Source_Sans_3({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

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
    <html lang={lang} className={`${fraunces.variable} ${sourceSans.variable} ${plexMono.variable}`}>
      <head>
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
