import { SiteDocument, siteMetadata } from "../../views/SiteDocument";

export { viewport } from "../../views/SiteDocument";
export const metadata = siteMetadata("en");

export default function EnglishLayout({ children }: { children: React.ReactNode }) {
  return <SiteDocument lang="en">{children}</SiteDocument>;
}
