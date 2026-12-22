import { extractErrorMessage } from "@pult/core-ui";
import { PultHttpError } from "@pult/sdk/browser";
import { HttpError } from "./api";

const HTTP_STATUS_PREFIX_PATTERN = /^HTTP \d{3}:\s*/u;

export function asHttpError(error: unknown): HttpError | PultHttpError | null {
  return error instanceof HttpError || error instanceof PultHttpError
    ? error
    : null;
}

export function getHttpErrorMessage(
  error: HttpError | PultHttpError,
): string | null {
  const bodyMessage = extractErrorMessage(error.body);
  if (bodyMessage) {
    return bodyMessage;
  }

  const normalizedMessage = extractErrorMessage(error.message);
  if (normalizedMessage === null) {
    return null;
  }
  const strippedMessage = normalizedMessage.replace(
    HTTP_STATUS_PREFIX_PATTERN,
    "",
  );
  return strippedMessage.length > 0 ? strippedMessage : null;
}

export function getLoadErrorReason(error: unknown): string | null {
  const httpError = asHttpError(error);
  return httpError === null
    ? extractErrorMessage(error)
    : getHttpErrorMessage(httpError);
}
