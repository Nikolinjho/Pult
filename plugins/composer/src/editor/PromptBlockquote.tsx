import Blockquote from "@tiptap/extension-blockquote";
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from "@tiptap/react";
import { experimental_useUiPreference as useUiPreference } from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

function QuoteView({ editor, deleteNode }: NodeViewProps) {
  const ru = useUiPreference("appearance.language") === "ru";
  return (
    <NodeViewWrapper className="relative pr-8 pointer-coarse:pr-10">
      <NodeViewContent />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        contentEditable={false}
        className="prompt-remove-quote absolute right-0 top-0 size-6 text-muted-foreground pointer-coarse:size-9"
        aria-label={ru ? "Удалить цитату" : "Remove quote"}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (!editor.isEditable) return;
          deleteNode();
          editor.commands.focus();
        }}
      >
        <Icon name="X" aria-hidden className="size-4" />
      </Button>
    </NodeViewWrapper>
  );
}

export const PromptBlockquote = Blockquote.extend({
  addNodeView() {
    return ReactNodeViewRenderer(QuoteView, { as: "blockquote" });
  },
});
