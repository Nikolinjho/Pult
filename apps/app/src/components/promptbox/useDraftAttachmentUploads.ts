import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { nanoid } from "nanoid";
import type { PromptDraftAttachment } from "@pult/client-core";
import {
  PROMPT_ATTACHMENT_MAX_BYTES,
  type InterfaceLanguage,
} from "@pult/domain";
import type { ExperimentalComposerFailedUpload } from "@pult/plugin-sdk";
import {
  readPendingAttachmentUploads,
  startPendingAttachmentUploads,
  updateAttachmentUpload,
  usePendingAttachmentUploads,
  type PendingAttachmentUpload,
} from "@/components/promptbox/usePendingAttachmentUploads";
import { useUploadPromptAttachment } from "@/hooks/mutations/project-mutations";
import { asHttpError, getHttpErrorMessage } from "@/lib/http-error";
import { useLanguage } from "@/lib/i18n";
import { isNetworkTransportError } from "@/lib/mutation-errors";
import { PromptAttachmentSizeError } from "@/lib/prompt-attachment-size";

interface DraftAttachmentUploadTarget {
  key: string;
  addAttachment: (attachment: PromptDraftAttachment) => void;
}

interface UseDraftAttachmentUploadsArgs {
  projectId: string;
  target: DraftAttachmentUploadTarget | null;
  transient?: boolean;
}

type UploadFailure = NonNullable<PendingAttachmentUpload["failure"]>;

function describeFailure(error: unknown, file: File): UploadFailure {
  const http = asHttpError(error);
  if (file.size > PROMPT_ATTACHMENT_MAX_BYTES) return { kind: "size" };
  const reason = http && getHttpErrorMessage(http);
  if (error instanceof PromptAttachmentSizeError || http?.status === 413) {
    return { kind: "connectionSize", reason };
  }
  if (isNetworkTransportError(error)) return { kind: "network" };
  return reason ? { kind: "server", reason } : { kind: "unknown" };
}

function failureMessage(failure: UploadFailure, language: InterfaceLanguage) {
  const ru = language === "ru";
  switch (failure.kind) {
    case "size": {
      const limit = PROMPT_ATTACHMENT_MAX_BYTES / (1024 * 1024);
      return ru
        ? `Лимит вложения — ${limit} МБ`
        : `Attachment limit is ${limit} MB`;
    }
    case "connectionSize":
      if (failure.reason) return failure.reason;
      return ru
        ? "Файл слишком большой для этого соединения"
        : "File too large for this connection";
    case "network":
      return ru ? "Нет связи с сервером" : "Could not reach the server";
    case "server":
      return ru && failure.reason.startsWith("HEIC images are not supported.")
        ? "Формат HEIC не поддерживается. Выбери изображение JPEG или PNG."
        : failure.reason;
    case "unknown":
      return ru ? "Не удалось загрузить файл" : "Attachment upload failed";
  }
}

function useActiveTargetKey(targetKey: string | null) {
  const activeKey = useRef(targetKey);
  useLayoutEffect(() => {
    activeKey.current = targetKey;
    return () => {
      activeKey.current = null;
    };
  }, [targetKey]);

  return useCallback(() => activeKey.current, []);
}

export function useDraftAttachmentUploads({
  projectId,
  target,
  transient = false,
}: UseDraftAttachmentUploadsArgs) {
  const { mutateAsync } = useUploadPromptAttachment();
  const language = useLanguage();
  const targetKey = target && projectId ? `${projectId}\0${target.key}` : null;
  const uploads = usePendingAttachmentUploads(targetKey, transient);
  const getActiveKey = useActiveTargetKey(targetKey);
  const addAttachment = target?.addAttachment;
  const upload = useCallback(
    async (batch: readonly PendingAttachmentUpload[]) => {
      const added: PromptDraftAttachment[] = [];
      if (targetKey === null || !addAttachment) return added;
      const expired = () => transient && getActiveKey() !== targetKey;
      for (const item of batch) {
        if (expired()) break;
        try {
          const attachment = await mutateAsync({
            projectId,
            file: item.file,
            uploadId: item.id,
          });
          if (expired()) break;
          addAttachment(attachment);
          added.push(attachment);
          updateAttachmentUpload(targetKey, item, null);
        } catch (error) {
          updateAttachmentUpload(targetKey, item, {
            ...item,
            failure: describeFailure(error, item.file),
          });
        }
      }
      return getActiveKey() === targetKey ? added : [];
    },
    [addAttachment, getActiveKey, mutateAsync, projectId, targetKey, transient],
  );

  const onAttachFiles = useCallback(
    async (files: File[]) => {
      if (!targetKey || getActiveKey() !== targetKey || !files.length)
        return [];
      return upload(startPendingAttachmentUploads(targetKey, files));
    },
    [getActiveKey, targetKey, upload],
  );

  const recover = useCallback(
    async (item: PendingAttachmentUpload, replacement?: File) => {
      if (!targetKey || getActiveKey() !== targetKey) return [];
      const next = replacement
        ? { id: nanoid(), file: replacement }
        : { id: item.id, file: item.file };
      if (!updateAttachmentUpload(targetKey, item, next)) return [];
      return upload([next]);
    },
    [getActiveKey, targetKey, upload],
  );

  const remove = useCallback(
    (item: PendingAttachmentUpload) => {
      if (targetKey && getActiveKey() === targetKey) {
        updateAttachmentUpload(targetKey, item, null);
      }
    },
    [getActiveKey, targetKey],
  );

  const attachments = useMemo(() => {
    const pendingUploads: PendingAttachmentUpload[] = [];
    const failedUploads: ExperimentalComposerFailedUpload[] = [];
    for (const item of uploads) {
      if (!item.failure) {
        pendingUploads.push(item);
        continue;
      }
      const { id, file, failure } = item;
      failedUploads.push({
        id,
        file,
        reason: failureMessage(failure, language),
        recovery:
          failure.kind === "size" || failure.kind === "connectionSize"
            ? { kind: "replace", run: (next) => recover(item, next) }
            : { kind: "retry", run: () => recover(item) },
        remove: () => remove(item),
      });
    }
    return {
      projectId,
      pendingUploads,
      experimental_failedUploads: failedUploads,
      isAttaching: pendingUploads.length > 0,
      error: failedUploads[0]?.reason ?? null,
      onAttachFiles,
    };
  }, [language, onAttachFiles, projectId, recover, remove, uploads]);

  const clearFailures = useCallback(() => {
    if (targetKey === null) return;
    for (const item of uploads) {
      if (item.failure) updateAttachmentUpload(targetKey, item, null);
    }
  }, [targetKey, uploads]);

  const hasPendingUploads = useCallback(
    () =>
      readPendingAttachmentUploads(getActiveKey()).some(
        (item) => !item.failure,
      ),
    [getActiveKey],
  );

  return { attachments, clearFailures, hasPendingUploads };
}
