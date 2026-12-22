import { extractErrorMessage, toRecord } from "@pult/core-ui";
import { appToast } from "@/components/ui/app-toast";
import { asHttpError, getHttpErrorMessage } from "./http-error";
import { documentTranslate } from "./i18n";
import {
  describeLifecycleError,
  formatLifecycleErrorDescription,
  type LifecycleErrorOperation,
} from "./lifecycle-errors";

const NETWORK_TRANSPORT_ERROR_MESSAGE =
  "Could not reach the server. Check that it is running and try again.";
const GENERIC_REQUEST_FAILED_MESSAGE = "Request failed";
const TRAILING_PERIOD_PATTERN = /\.$/u;
const GENERIC_HTTP_FAILURE_PATTERN =
  /^(?:internal server error|bad gateway|service unavailable|gateway time-?out|request failed(?: with status \d{3})?)\.?$/iu;

interface MutationErrorMessageOptions {
  error: unknown;
  fallbackMessage: string;
  lifecycleOperation?: LifecycleErrorOperation | undefined;
  prefersFallbackToGenericHttpFailure?: boolean;
}

interface MutationErrorMeta {
  errorMessage?: string;
  lifecycleOperation?: LifecycleErrorOperation;
  showErrorToast?: boolean;
}

type MutationErrorMetaInput = Readonly<Record<string, unknown>> | undefined;

function normalizeMessage(message: string): string {
  return message.replace(/\s+/g, " ").trim();
}

export function isAbortLikeError(error: unknown): boolean {
  return toRecord(error)?.name === "AbortError";
}

export function isNetworkTransportError(error: unknown): boolean {
  if (asHttpError(error) !== null || isAbortLikeError(error)) {
    return false;
  }

  const record = toRecord(error);
  if (!record || typeof record.message !== "string") {
    return false;
  }

  const normalizedMessage = normalizeMessage(record.message).toLowerCase();
  return (
    normalizedMessage.includes("failed to fetch") ||
    normalizedMessage.includes("load failed") ||
    normalizedMessage.includes("networkerror")
  );
}

function toLifecycleErrorOperation(
  value: unknown,
): LifecycleErrorOperation | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  switch (value) {
    case "archive_thread":
    case "create_thread":
    case "edit_message":
    case "load_diff":
    case "load_git_status":
    case "load_thread_storage":
    case "open_terminal":
    case "queue_message":
    case "reorder_queued_message":
    case "resolve_interaction":
    case "send_message":
    case "send_queued_message":
    case "set_queued_message_group_boundary":
    case "stop_thread":
    case "update_queued_message":
    case "update_merge_base":
      return value;
    default:
      return undefined;
  }
}

export function getMutationErrorMeta(
  value: MutationErrorMetaInput,
): MutationErrorMeta {
  if (!value) {
    return {};
  }

  const errorMessage =
    typeof value.errorMessage === "string"
      ? normalizeMessage(value.errorMessage)
      : undefined;
  const showErrorToast =
    typeof value.showErrorToast === "boolean"
      ? value.showErrorToast
      : undefined;
  const lifecycleOperation = toLifecycleErrorOperation(
    value.lifecycleOperation,
  );

  return {
    ...(errorMessage ? { errorMessage } : {}),
    ...(lifecycleOperation ? { lifecycleOperation } : {}),
    ...(showErrorToast === undefined ? {} : { showErrorToast }),
  };
}

function isGenericHttpFailure(body: unknown, message: string): boolean {
  const hasUnreadableBody =
    toRecord(body) !== null && extractErrorMessage(body) === null;
  return hasUnreadableBody || GENERIC_HTTP_FAILURE_PATTERN.test(message);
}

export function getMutationErrorMessage({
  error,
  fallbackMessage,
  lifecycleOperation,
  prefersFallbackToGenericHttpFailure = false,
}: MutationErrorMessageOptions): string {
  const lifecycleErrorDescription = describeLifecycleError({
    error,
    operation: lifecycleOperation,
  });
  if (lifecycleErrorDescription) {
    return formatLifecycleErrorDescription(lifecycleErrorDescription);
  }

  const httpError = asHttpError(error);
  if (httpError !== null) {
    const message = getHttpErrorMessage(httpError);
    return message === null ||
      (prefersFallbackToGenericHttpFailure &&
        isGenericHttpFailure(httpError.body, message))
      ? fallbackMessage
      : message;
  }

  if (isNetworkTransportError(error)) {
    return documentTranslate()(NETWORK_TRANSPORT_ERROR_MESSAGE);
  }

  const extractedMessage = extractErrorMessage(error);
  if (!extractedMessage) {
    return fallbackMessage;
  }

  const normalizedMessage = normalizeMessage(extractedMessage);
  return normalizedMessage.length > 0 ? normalizedMessage : fallbackMessage;
}

export function shouldShowMutationErrorToast(error: unknown): boolean {
  return !isAbortLikeError(error);
}

export function showMutationErrorToast({
  error,
  fallbackMessage,
  lifecycleOperation,
}: MutationErrorMessageOptions): void {
  if (!shouldShowMutationErrorToast(error)) {
    return;
  }

  const lifecycleDescription = describeLifecycleError({
    error,
    operation: lifecycleOperation,
  });
  if (lifecycleDescription) {
    appToast.error(lifecycleDescription.title, {
      description: lifecycleDescription.body,
    });
    return;
  }

  const message = getMutationErrorMessage({
    error,
    fallbackMessage,
    lifecycleOperation,
  }).replace(TRAILING_PERIOD_PATTERN, "");
  if (message === GENERIC_REQUEST_FAILED_MESSAGE) {
    appToast.error("Request failed", {
      description: "Please try again",
    });
    return;
  }

  const title = normalizeMessage(fallbackMessage).replace(
    TRAILING_PERIOD_PATTERN,
    "",
  );
  appToast.error(
    title,
    message === title ? undefined : { description: message },
  );
}

export function reportMutationError(
  options: MutationErrorMessageOptions,
): Error {
  showMutationErrorToast(options);
  return new Error(getMutationErrorMessage(options));
}
