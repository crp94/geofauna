import type { Language } from "../../types/species";
import { GamePage } from "../../views/GamePage";

export default function Page({ params }: { params: { lang: Language } }) {
  return <GamePage lang={params.lang} />;
}
