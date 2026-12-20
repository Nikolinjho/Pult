import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

const previewKey = new PluginKey<DecorationSet>("attachmentMentionPreview");

export const AttachmentMentionPreview = Extension.create({
  name: "attachmentMentionPreview",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: previewKey,
        state: {
          init: () => DecorationSet.empty,
          apply(transaction, previous) {
            if (transaction.docChanged) return DecorationSet.empty;
            return transaction.getMeta(previewKey) ?? previous;
          },
        },
        props: {
          decorations: (state) => previewKey.getState(state),
        },
      }),
    ];
  },
});

export function showAttachmentPreview(
  view: EditorView,
  preview: { at: number; element: HTMLElement } | null,
) {
  const decorations = preview
    ? DecorationSet.create(view.state.doc, [
        Decoration.widget(preview.at, preview.element, {
          ignoreSelection: true,
        }),
      ])
    : DecorationSet.empty;
  view.dispatch(
    view.state.tr
      .setMeta(previewKey, decorations)
      .setMeta("addToHistory", false),
  );
}

export function attachmentMentionPositions(doc: Node) {
  const positions: number[] = [];
  function add(position: number) {
    if (positions.at(-1) !== position) positions.push(position);
  }
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    const start = pos + 1;
    add(start);
    node.forEach((child, offset) => {
      if (child.isText) {
        for (const word of child.text!.matchAll(/\S+/gu)) {
          add(start + offset + word.index);
        }
      } else {
        add(start + offset);
        if (child.type.name === "hardBreak") add(start + offset + 1);
      }
    });
    add(start + node.content.size);
    return false;
  });
  return positions;
}

export function nearestPositionIndex(positions: number[], pos: number) {
  let low = 0;
  let high = positions.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (positions[mid]! < pos) low = mid + 1;
    else high = mid;
  }
  return low > 0 && pos - positions[low - 1]! < positions[low]! - pos
    ? low - 1
    : low;
}

export function attachmentPositionAtPoint(
  view: EditorView,
  preview: HTMLElement | null,
  x: number,
  y: number,
) {
  const viewport =
    view.dom.closest("[data-promptbox-editor-scroll]") ?? view.dom;
  const bounds = viewport.getBoundingClientRect();
  if (
    x < bounds.left ||
    x > bounds.right ||
    y < bounds.top ||
    y > bounds.bottom
  )
    return null;
  if (preview) {
    preview.style.position = "absolute";
    preview.style.visibility = "hidden";
  }
  try {
    const rect = view.dom.getBoundingClientRect();
    const left = Math.max(rect.left + 1, Math.min(x, rect.right - 1));
    const top = Math.max(rect.top + 1, Math.min(y, rect.bottom - 1));
    return view.posAtCoords({ left, top })?.pos ?? null;
  } finally {
    if (preview) {
      preview.style.removeProperty("position");
      preview.style.removeProperty("visibility");
    }
  }
}
