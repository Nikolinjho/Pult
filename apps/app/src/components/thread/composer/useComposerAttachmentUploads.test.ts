// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDeferredPromise } from "@pult/test-helpers";
import { PROMPT_ATTACHMENT_MAX_BYTES } from "@pult/domain";
import type { PromptDraftAttachment } from "@pult/client-core";
import { PultHttpError } from "@pult/sdk/browser";
import { PromptAttachmentSizeError } from "@/lib/prompt-attachment-size";
import { useDraftAttachmentUploads } from "@/components/promptbox/useDraftAttachmentUploads";
import { useComposerAttachmentUploads } from "./useComposerAttachmentUploads";

const mocks = vi.hoisted(() => ({ upload: vi.fn(), language: "en" }));
vi.mock("@/hooks/mutations/project-mutations", () => ({
  useUploadPromptAttachment: () => ({ mutateAsync: mocks.upload }),
}));
vi.mock("@/lib/i18n", () => ({ useLanguage: () => mocks.language }));

afterEach(() => {
  cleanup();
  mocks.upload.mockReset();
  mocks.language = "en";
});

const uploaded: PromptDraftAttachment = {
  type: "localFile",
  path: "uploads/old.txt",
  name: "old.txt",
  sizeBytes: 3,
};

function renderDraft(key: string) {
  return renderHook(
    (target) => useDraftAttachmentUploads({ projectId: "project-a", target }),
    { initialProps: { key, addAttachment: vi.fn() } },
  );
}

describe("Загрузка вложений в черновик", () => {
  it("при смене треда добавляет поздний результат только в исходный черновик", async () => {
    const addToThreadA = vi.fn();
    const addToThreadB = vi.fn();
    const pending = createDeferredPromise<PromptDraftAttachment>();
    mocks.upload.mockReturnValueOnce(pending.promise);
    const { result, rerender } = renderDraft("first");
    rerender({ key: "thread-a", addAttachment: addToThreadA });
    let batch!: Promise<PromptDraftAttachment[]>;
    act(() => {
      batch = result.current.attachments.onAttachFiles([
        new File(["old"], "old.txt"),
      ]);
    });
    expect(result.current.attachments.isAttaching).toBe(true);
    rerender({ key: "thread-b", addAttachment: addToThreadB });
    expect(result.current.attachments.pendingUploads).toEqual([]);
    await act(async () => {
      pending.resolve(uploaded);
      expect(await batch).toEqual([]);
    });
    expect(addToThreadA).toHaveBeenCalledWith(uploaded);
    expect(addToThreadB).not.toHaveBeenCalled();
  });

  it("сохраняет сбой в исходном треде после размонтирования и игнорирует устаревшие действия", async () => {
    const pending = createDeferredPromise<PromptDraftAttachment>();
    const retry = createDeferredPromise<PromptDraftAttachment>();
    mocks.upload
      .mockReturnValueOnce(pending.promise)
      .mockReturnValueOnce(retry.promise);
    const file = new File(["old"], "old.txt");
    const first = renderDraft("return-a");
    let batch!: Promise<PromptDraftAttachment[]>;
    act(() => {
      batch = first.result.current.attachments.onAttachFiles([file]);
    });
    first.unmount();
    const { result, rerender } = renderDraft("return-b");
    await act(async () => {
      pending.reject(new TypeError("Failed to fetch"));
      await batch;
    });
    expect(result.current.attachments.experimental_failedUploads).toEqual([]);
    const threadA = { key: "return-a", addAttachment: vi.fn() };
    const threadB = { key: "return-b", addAttachment: vi.fn() };
    rerender(threadA);
    const [failure] = result.current.attachments.experimental_failedUploads;
    expect(failure?.file).toBe(file);
    const action = failure!.recovery;
    if (action.kind !== "retry") throw new Error("Нет повтора");
    rerender(threadB);
    failure!.remove();
    expect(await action.run()).toEqual([]);
    expect(mocks.upload).toHaveBeenCalledOnce();
    rerender(threadA);
    let response!: ReturnType<typeof action.run>;
    act(() => {
      response = action.run();
      failure!.remove();
    });
    expect(result.current.attachments.pendingUploads[0]?.file).toBe(file);
    expect(result.current.attachments.experimental_failedUploads).toEqual([]);
    expect(mocks.upload.mock.calls[1]).toEqual(mocks.upload.mock.calls[0]);
    rerender(threadB);
    await act(async () => {
      retry.resolve(uploaded);
      expect(await response).toEqual([]);
    });
    expect(threadA.addAttachment).toHaveBeenCalledWith(uploaded);
    expect(threadB.addAttachment).not.toHaveBeenCalled();
    rerender(threadA);
    expect(result.current.attachments.isAttaching).toBe(false);
    expect(result.current.attachments.experimental_failedUploads).toEqual([]);
  });

  it("показывает отдельные причины и убирает только выбранное вложение", async () => {
    const message =
      "HEIC images are not supported. Convert the image to JPEG or PNG before attaching it.";
    mocks.upload
      .mockRejectedValueOnce(
        new PultHttpError({
          body: { code: "invalid_request", message },
          code: "invalid_request",
          message,
          status: 400,
        }),
      )
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));

    const { result } = renderDraft("reasons");
    await act(async () => {
      await result.current.attachments.onAttachFiles([
        new File(["a"], "same.heic"),
        new File(["b"], "same.heic"),
      ]);
    });
    const failures = result.current.attachments.experimental_failedUploads;
    expect(failures.map((entry) => entry.reason)).toEqual([
      message,
      "Could not reach the server",
    ]);
    act(() => failures[0]!.remove());
    expect(
      result.current.attachments.experimental_failedUploads.map(
        (entry) => entry.id,
      ),
    ).toEqual([failures[1]!.id]);
    act(() => result.current.clearFailures());
    expect(result.current.attachments.error).toBeNull();
  });

  it("после повторного сбоя обновляет причину и не принимает старую команду удаления", async () => {
    const message = "Request body exceeds the server limit";
    mocks.upload
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(
        new PultHttpError({
          body: { message },
          code: "invalid_request",
          message,
          status: 413,
        }),
      );
    const { result } = renderDraft("retry-limit");
    await act(async () => {
      await result.current.attachments.onAttachFiles([
        new File(["a"], "clip.mp4"),
      ]);
    });
    const first = result.current.attachments.experimental_failedUploads[0]!;
    const retry = first.recovery;
    if (retry.kind !== "retry") throw new Error("Нет повтора");
    await act(async () => {
      await retry.run();
      first.remove();
      await retry.run();
    });
    expect(mocks.upload).toHaveBeenCalledTimes(2);
    const failed = result.current.attachments.experimental_failedUploads[0]!;
    expect(failed.id).toBe(first.id);
    expect(failed.reason).toBe(message);
    expect(failed.recovery.kind).toBe("replace");
    act(() => failed.remove());
  });

  it("предлагает замену большого файла и создаёт для неё новый ID", async () => {
    mocks.language = "ru";
    const file = new File(["x"], "large.mp4");
    Object.defineProperty(file, "size", {
      value: PROMPT_ATTACHMENT_MAX_BYTES + 1,
    });
    mocks.upload
      .mockRejectedValueOnce(new PromptAttachmentSizeError("large.mp4"))
      .mockResolvedValueOnce(uploaded);
    const { result } = renderDraft("size");
    await act(async () => {
      await result.current.attachments.onAttachFiles([file]);
    });
    const failed = result.current.attachments.experimental_failedUploads[0]!;
    expect(failed.reason).toBe("Лимит вложения — 35 МБ");
    const action = failed.recovery;
    if (action.kind !== "replace") throw new Error("Нет замены");
    const replacement = new File(["old"], "old.txt");
    await act(async () => {
      expect(await action.run(replacement)).toEqual([uploaded]);
    });
    expect(mocks.upload.mock.calls[1]![0].file).toBe(replacement);
    expect(mocks.upload.mock.calls[1]![0].uploadId).not.toBe(failed.id);
    expect(result.current.attachments.experimental_failedUploads).toEqual([]);
  });

  it("не переносит ошибку и поздний ответ в следующий редактор очереди", async () => {
    const pending = createDeferredPromise<PromptDraftAttachment>();
    mocks.upload
      .mockRejectedValueOnce(new Error("failure"))
      .mockReturnValueOnce(pending.promise);
    const setDraft = vi.fn();
    const inlineSessionRef = { current: { editSessionId: 1, setDraft } };
    const { result, rerender } = renderHook(
      (inlineEditSessionId) =>
        useComposerAttachmentUploads({
          projectId: "project-a",
          draftStorageKey: "bottom",
          addDraftAttachment: vi.fn(),
          inlineEditSessionId,
          inlineSessionRef,
        }),
      { initialProps: 1 },
    );
    const file = new File(["x"], "inline.txt");
    await act(async () => {
      await result.current.inline.attachments.onAttachFiles([file]);
    });
    expect(result.current.inline.attachments.error).toBe(
      "Attachment upload failed",
    );
    expect(result.current.bottom.attachments.error).toBeNull();
    let batch!: Promise<PromptDraftAttachment[]>;
    act(() => {
      batch = result.current.inline.attachments.onAttachFiles([file]);
    });
    inlineSessionRef.current = { editSessionId: 2, setDraft };
    rerender(2);
    await act(async () => {
      pending.resolve(uploaded);
      expect(await batch).toEqual([]);
    });
    expect(setDraft).not.toHaveBeenCalled();
    expect(result.current.inline.attachments.error).toBeNull();
    expect(result.current.inline.attachments.pendingUploads).toEqual([]);
  });
});
