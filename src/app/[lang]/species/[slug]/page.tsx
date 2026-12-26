import type { Language } from "../../../../types/species";
import { SpeciesView, speciesMetadata, speciesParams } from "../../../../views/SpeciesView";

type Props = { params: { lang: Language; slug: string } };

export const dynamicParams = false;
export const generateStaticParams = speciesParams;
export const generateMetadata = ({ params }: Props) => speciesMetadata(params.slug, params.lang);

export default function Page({ params }: Props) {
  return <SpeciesView slug={params.slug} lang={params.lang} />;
}
