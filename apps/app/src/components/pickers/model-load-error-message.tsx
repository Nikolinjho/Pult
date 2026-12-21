import { ExpandableText } from "@pult/shared-ui/expandable-text";
import type { ReactNode } from "react";
import type { SystemExecutionOptionsModelLoadError } from "@pult/server-contract";
import { english, useTranslate, type Translate } from "@/lib/i18n";
import { useUrlAnchorClickHandler } from "@/lib/url-open-routing";

interface ModelLoadErrorMessageProps {
  error: SystemExecutionOptionsModelLoadError;
  providerLabel: string;
  installUrl?: string;
}

interface FormatModelLoadErrorTextArgs {
  t?: Translate;
  error: SystemExecutionOptionsModelLoadError;
  providerLabel: string;
}

export function formatModelLoadErrorSummary({
  providerLabel,
  t = english,
}: Pick<FormatModelLoadErrorTextArgs, "providerLabel" | "t">): string {
  return t("Could not load models for {provider}.").replace(
    "{provider}",
    providerLabel,
  );
}

export function formatModelLoadErrorReason({
  error,
  t = english,
}: Pick<FormatModelLoadErrorTextArgs, "error" | "t">): string | null {
  switch (error.code) {
    case "provider_unavailable":
      return t("Provider plugin failed to load");
    case "missing_executable":
      return t("CLI not found");
    case "auth_required":
      return t("Not signed in");
    case "timeout":
      return t("Timed out");
    case "failed":
      return error.detail;
  }
}

export function formatModelLoadErrorText(
  args: FormatModelLoadErrorTextArgs,
): string {
  const summary = formatModelLoadErrorSummary(args);
  const reason = formatModelLoadErrorReason(args);
  return reason === null ? summary : `${summary} ${reason}.`;
}

export function formatModelLoadErrorTitle(
  args: FormatModelLoadErrorTextArgs,
): string {
  const summary = formatModelLoadErrorSummary(args);
  const detail = args.error.detail ?? formatModelLoadErrorReason(args);
  return detail === null ? summary : `${summary}\n${detail}`;
}

export function ModelLoadErrorMessage({
  error,
  providerLabel,
  installUrl,
}: ModelLoadErrorMessageProps): ReactNode {
  const t = useTranslate();
  const helpUrl = error.code === "missing_executable" ? installUrl : undefined;
  const handleHelpLinkClick = useUrlAnchorClickHandler(helpUrl);
  const reason = formatModelLoadErrorReason({ error, t });
  const signInGuidance =
    error.code === "auth_required" &&
    error.detail !== reason &&
    error.detail !== formatModelLoadErrorReason({ error })
      ? error.detail
      : null;

  return (
    <>
      <span className="block">
        {formatModelLoadErrorSummary({ providerLabel, t })}
      </span>
      {reason === null ? null : (
        <ExpandableText
          expandLabel={t("Show details")}
          className="mt-1 opacity-80"
        >
          {helpUrl === undefined ? (
            reason
          ) : (
            <a
              href={helpUrl}
              target="_blank"
              rel="noreferrer"
              onClick={handleHelpLinkClick}
              className="underline underline-offset-2 hover:text-foreground"
            >
              {reason}
            </a>
          )}
        </ExpandableText>
      )}
      {signInGuidance === null ? null : (
        <ExpandableText
          expandLabel={t("Show details")}
          className="mt-1 opacity-80"
        >
          {signInGuidance}
        </ExpandableText>
      )}
    </>
  );
}
