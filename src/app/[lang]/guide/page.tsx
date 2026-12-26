import type { Language } from "../../../types/species";
import { GuidePage } from "../../../views/GuidePage";
import { pageMetadata } from "../../../views/pageMetadata";

type Props = { params: { lang: Language } };

export const generateMetadata = ({ params }: Props) => pageMetadata(params.lang, "/guide", "fieldGuide", "guideMetaDescription");

export default function Page({ params }: Props) {
  return <GuidePage lang={params.lang} />;
}
