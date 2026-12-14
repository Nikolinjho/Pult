import type { ExperimentalPaletteAction } from "@pult/plugin-sdk";
import { usePaletteAction } from "@/lib/command-palette/use-palette-actions";
import { usePultContext } from "./plugin-pult-context";

export function usePluginPaletteAction(
  id: string | null,
): ExperimentalPaletteAction | null {
  const { projectId, threadId } = usePultContext();
  return usePaletteAction({ id, projectId, threadId });
}
