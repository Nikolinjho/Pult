import { useCodeOverflowDefault } from "@/lib/appearance/appearance-preferences";
import { PluginReplacementSlot } from "@/components/plugin/PluginReplacementSlot";
import { PultSourceCodeSplit } from "./PultSourceCodeSplit";
import { useSourceCodeRendererReplacement } from "./codeRendererProvider";
import { type PultSourceCodeProps } from "./code-rendering";

const SOURCE_CODE_RENDERER_SLOT_KIND = "sourceCodeRenderer";

interface SourceCodeHostProps extends Omit<
  PultSourceCodeProps,
  "overflow" | "highlightedLines"
> {
  overflow?: PultSourceCodeProps["overflow"];
  highlightedLines?: PultSourceCodeProps["highlightedLines"];
}

export function SourceCodeHost({
  content,
  path,
  cacheKey,
  overflow: overflowProp,
  highlightedLines = null,
  className,
  scrollToHighlightedLines,
  onSelectionAddToChat,
}: SourceCodeHostProps) {
  const overflowDefault = useCodeOverflowDefault();
  const overflow = overflowProp ?? overflowDefault;
  const replacement = useSourceCodeRendererReplacement();

  const original = (
    <PultSourceCodeSplit
      content={content}
      path={path}
      cacheKey={cacheKey}
      overflow={overflow}
      highlightedLines={highlightedLines}
      className={className}
      scrollToHighlightedLines={scrollToHighlightedLines}
      onSelectionAddToChat={onSelectionAddToChat}
    />
  );

  return (
    <PluginReplacementSlot
      replacement={replacement}
      original={original}
      slotKind={SOURCE_CODE_RENDERER_SLOT_KIND}
    >
      {(slot, BoundOriginal) => (
        <div className={className}>
          <slot.component
            content={content}
            path={path}
            overflow={overflow}
            highlightedLines={highlightedLines}
            Original={BoundOriginal}
          />
        </div>
      )}
    </PluginReplacementSlot>
  );
}
