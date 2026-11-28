import { useRequirePierreWorkerPool } from "@/lib/pierre-worker-pool-gate";
import { useEffect } from "react";
import { PultDiffSplit } from "./PultDiffSplit";
import { PultSourceCodeSplit } from "./PultSourceCodeSplit";
import {
  useDiffRendererReplacement,
  useSourceCodeRendererReplacement,
} from "./codeRendererProvider";

export function useDiffRendererLoad(): void {
  const builtin = useDiffRendererReplacement().kind === "owner";
  useRequirePierreWorkerPool(builtin);
  useEffect(() => {
    if (builtin) void PultDiffSplit.preload();
  }, [builtin]);
}

export function useSourceCodeRendererLoad(): void {
  const builtin = useSourceCodeRendererReplacement().kind === "owner";
  useRequirePierreWorkerPool(builtin);
  useEffect(() => {
    if (builtin) void PultSourceCodeSplit.preload();
  }, [builtin]);
}
