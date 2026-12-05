import { useMemo } from "react";
<<<<<<< HEAD
import type { ExperimentalDiffFullFileContents } from "@pult/plugin-sdk";
import { useCodeOverflowDefault } from "@/lib/appearance/appearance-preferences";
=======
import type {
  ExperimentalDiffFullFileContents,
  ExperimentalDiffLineComments,
} from "@pult/plugin-sdk";
>>>>>>> main
import { PluginReplacementSlot } from "@/components/plugin/PluginReplacementSlot";
import type { ParsedGitDiffFile } from "@pult/shared-ui/git-diff/parsing";
import { buildFileDiffPatchText } from "@pult/shared-ui/git-diff/patch-text";
import { PultDiffSplit } from "./PultDiffSplit";
import { useDiffRendererReplacement } from "./codeRendererProvider";
import { DEFAULT_DIFF_VIEW } from "./code-rendering";
import type { DiffPresentation } from "@pult/shared-ui/git-diff/renderers";

const DIFF_RENDERER_SLOT_KIND = "diffRenderer";

interface DiffHostProps extends Partial<DiffPresentation> {
  file: ParsedGitDiffFile;
  patchText?: string;
  fullFileContents: ExperimentalDiffFullFileContents | null;
  className?: string;
  onSelectionAddToChat?: (text: string) => void;
  lineComments?: ExperimentalDiffLineComments;
}

export function DiffHost({
  file,
  patchText,
  fullFileContents,
  view = DEFAULT_DIFF_VIEW,
  overflow: overflowProp,
  showLineNumbers = true,
  className,
  onSelectionAddToChat,
  lineComments,
}: DiffHostProps) {
  const overflowDefault = useCodeOverflowDefault();
  const overflow = overflowProp ?? overflowDefault;
  const replacement = useDiffRendererReplacement();
  const isReplaced = replacement.kind === "plugin";
  const semanticPatch = useMemo(
    () => (isReplaced ? (patchText ?? buildFileDiffPatchText(file)) : ""),
    [file, isReplaced, patchText],
  );

  const original = (
    <PultDiffSplit
      file={file}
      patchText={patchText}
      fullFileContents={fullFileContents}
      view={view}
      overflow={overflow}
      showLineNumbers={showLineNumbers}
      className={className}
      onSelectionAddToChat={onSelectionAddToChat}
      lineComments={lineComments}
    />
  );

  return (
    <PluginReplacementSlot
      replacement={replacement}
      original={original}
      slotKind={DIFF_RENDERER_SLOT_KIND}
    >
      {(slot, BoundOriginal) => (
        <div className={className}>
          <slot.component
            patch={semanticPatch}
            path={file.name}
            view={view}
            overflow={overflow}
            showLineNumbers={showLineNumbers}
            experimental_fullFileContents={fullFileContents}
            Original={BoundOriginal}
          />
        </div>
      )}
    </PluginReplacementSlot>
  );
}
