import { SiteDocument, siteMetadata } from "../../views/SiteDocument";
import type { Language } from "../../types/species";

export { viewport } from "../../views/SiteDocument";

/** Spanish and Italian. English has its own layout at the root, so any other prefix is a 404. */
export const dynamicParams = false;
export const generateStaticParams = () => [{ lang: "es" }, { lang: "it" }];
export const generateMetadata = ({ params }: { params: { lang: Language } }) => siteMetadata(params.lang);

export default function TranslatedLayout({ children, params }: { children: React.ReactNode; params: { lang: Language } }) {
  return <SiteDocument lang={params.lang}>{children}</SiteDocument>;
}
