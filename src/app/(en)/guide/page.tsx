import { GuidePage } from "../../../views/GuidePage";
import { pageMetadata } from "../../../views/pageMetadata";

export const metadata = pageMetadata("en", "/guide", "fieldGuide", "guideMetaDescription");

export default function Page() {
  return <GuidePage lang="en" />;
}
