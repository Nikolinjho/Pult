import { defineSplit } from "@/lib/define-split";
import { SourceLoadingSkeleton } from "./code-loading-skeletons";
import type { PultSourceCodeProps } from "./code-rendering";

export const PultSourceCodeSplit = defineSplit<PultSourceCodeProps>({
  id: "pult-source-code",
  load: () => import("./PultSourceCode").then((module) => module.default),
  loading: () => <SourceLoadingSkeleton />,
  tier: "intent",
});
