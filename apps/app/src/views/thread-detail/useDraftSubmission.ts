import { useMemo, useSyncExternalStore } from "react";

import type { ComposerSubmitExtras } from "@pult/plugin-sdk/internal/composer-handle";
import {
  getMutationErrorMessage,
  isAbortLikeError,
  reportMutationError,
} from "@/lib/mutation-errors";

type DraftAction = "send" | "queue" | "steer" | "interrupt";

class DraftSendError extends Error {
  readonly action: DraftAction;

  constructor(message: string, action: DraftAction) {
    super(message);
    this.action = action;
  }
}

export function draftSendError(
  error: unknown,
  action: DraftAction,
  { sendAt, pluginSubmission }: ComposerSubmitExtras,
): Error {
  const queued = action === "queue";
  const options = {
    error,
    fallbackMessage: queued
      ? "Failed to queue message"
      : action === "interrupt"
        ? "Failed to interrupt and send"
        : "Failed to send message",
    lifecycleOperation: queued ? "queue_message" : "send_message",
  } as const;
  if (
    sendAt !== undefined ||
    pluginSubmission !== undefined ||
    isAbortLikeError(error)
  ) {
    return reportMutationError(options);
  }
  return new DraftSendError(getMutationErrorMessage(options), action);
}

interface SubmissionState {
  isSubmitting: boolean;
  failedAction: DraftAction | null;
}

const idle: SubmissionState = { isSubmitting: false, failedAction: null };

type Submission = { state: SubmissionState; listeners: Set<() => void> };

const submissions = new Map<string, Submission>();

function getSubmission(key: string): Submission {
  let submission = submissions.get(key);
  if (!submission) {
    submission = { state: idle, listeners: new Set() };
    submissions.set(key, submission);
  }
  return submission;
}

function discardUnusedSubmission(key: string, submission: Submission) {
  if (
    !submission.state.isSubmitting &&
    submission.listeners.size === 0 &&
    submissions.get(key) === submission
  ) {
    submissions.delete(key);
  }
}

function notify(submission: Submission) {
  for (const listener of submission.listeners) listener();
}

async function submitDraftForKey(
  storageKey: string,
  action: () => Promise<void>,
): Promise<void> {
  const submission = getSubmission(storageKey);
  if (submission.state.isSubmitting) {
    throw new Error("A message is already being submitted.");
  }
  const previous = submission.state;
  submission.state = { ...previous, isSubmitting: true };
  try {
    notify(submission);
    await action();
    submission.state = idle;
  } catch (error) {
    submission.state =
      error instanceof DraftSendError
        ? { isSubmitting: false, failedAction: error.action }
        : previous;
    throw error;
  } finally {
    notify(submission);
    discardUnusedSubmission(storageKey, submission);
  }
}

export function useDraftSubmission(storageKey: string) {
  const store = useMemo(
    () => ({
      getSnapshot: () => submissions.get(storageKey)?.state ?? idle,
      subscribe: (listener: () => void) => {
        const submission = getSubmission(storageKey);
        submission.listeners.add(listener);
        return () => {
          submission.listeners.delete(listener);
          discardUnusedSubmission(storageKey, submission);
        };
      },
      submitDraft: (action: () => Promise<void>) =>
        submitDraftForKey(storageKey, action),
    }),
    [storageKey],
  );

  return {
    ...useSyncExternalStore(store.subscribe, store.getSnapshot, () => idle),
    submitDraft: store.submitDraft,
  };
}
