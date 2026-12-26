import type { Language } from "../../../types/species";
import { CataloguePage } from "../../../views/CataloguePage";
import { pageMetadata } from "../../../views/pageMetadata";

type Props = { params: { lang: Language } };

export const generateMetadata = ({ params }: Props) => pageMetadata(params.lang, "/archive", "catalogTitle", "catalogMetaDescription");

export default function Page({ params }: Props) {
  return <CataloguePage lang={params.lang} />;
}
