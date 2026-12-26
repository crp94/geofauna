import { CataloguePage } from "../../../views/CataloguePage";
import { pageMetadata } from "../../../views/pageMetadata";

export const metadata = pageMetadata("en", "/archive", "catalogTitle", "catalogMetaDescription");

export default function Page() {
  return <CataloguePage lang="en" />;
}
