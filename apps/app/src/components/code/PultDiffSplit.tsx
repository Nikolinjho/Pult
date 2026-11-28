import { defineSplit } from "@/lib/define-split";
import { DiffLoadingSkeleton } from "@pult/shared-ui/diff-loading-skeleton";
import type { PultDiffProps } from "./code-rendering";

export const PultDiffSplit = defineSplit<PultDiffProps>({
  id: "pult-diff",
  load: () => import("./PultDiff").then((module) => module.default),
  loading: () => <DiffLoadingSkeleton />,
  tier: "intent",
});
