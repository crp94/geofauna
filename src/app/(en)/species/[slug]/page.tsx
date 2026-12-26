import { SpeciesView, speciesMetadata, speciesParams } from "../../../../views/SpeciesView";

type Props = { params: { slug: string } };

export const dynamicParams = false;
export const generateStaticParams = speciesParams;
export const generateMetadata = ({ params }: Props) => speciesMetadata(params.slug, "en");

export default function Page({ params }: Props) {
  return <SpeciesView slug={params.slug} lang="en" />;
}
