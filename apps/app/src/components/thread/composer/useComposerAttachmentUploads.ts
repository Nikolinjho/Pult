import { useCallback, useState } from "react";
import { nanoid } from "nanoid";
import { useDraftAttachmentUploads } from "@/components/promptbox/useDraftAttachmentUploads";
import type { PromptDraftAttachment } from "@pult/client-core";
import type { InlineComposerDraftSession } from "./useActiveComposerDraft";

interface UseComposerAttachmentUploadsArgs {
  projectId: string;
  draftStorageKey: string;
  addDraftAttachment: (attachment: PromptDraftAttachment) => void;
  inlineEditSessionId: number | null;
  inlineSessionRef: React.RefObject<InlineComposerDraftSession | null>;
}

export function useComposerAttachmentUploads({
  projectId,
  draftStorageKey,
  addDraftAttachment,
  inlineEditSessionId,
  inlineSessionRef,
}: UseComposerAttachmentUploadsArgs) {
  const bottom = useDraftAttachmentUploads({
    projectId,
    target: { key: draftStorageKey, addAttachment: addDraftAttachment },
  });
  const [inlineUploadScope] = useState(nanoid);
  const addInlineAttachment = useCallback(
    (uploaded: PromptDraftAttachment) => {
      const current = inlineSessionRef.current;
      if (current === null || current.editSessionId !== inlineEditSessionId) {
        return;
      }
      current.setDraft((draft) =>
        draft.attachments.some((existing) => existing.path === uploaded.path)
          ? draft
          : { ...draft, attachments: [...draft.attachments, uploaded] },
      );
    },
    [inlineEditSessionId, inlineSessionRef],
  );
  const inline = useDraftAttachmentUploads({
    transient: true,
    projectId,
    target:
      inlineEditSessionId !== null
        ? {
            key: `${inlineUploadScope}:${inlineEditSessionId}`,
            addAttachment: addInlineAttachment,
          }
        : null,
  });

  return { bottom, inline };
}
