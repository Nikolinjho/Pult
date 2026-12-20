import { useId, useState } from "react";
import type { ExperimentalProviderModelPickerValue } from "@pult/plugin-sdk";
import type { Thread } from "@pult/domain";
import type {
  ThreadHandoffEnvironment,
  ThreadResponse,
} from "@pult/server-contract";
import { Badge } from "@pult/shared-ui/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@pult/shared-ui/collapsible";
import { Icon } from "@pult/shared-ui/icon";
import { Button } from "@pult/shared-ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@pult/shared-ui/dialog";
import { RadioGroup, RadioGroupItem } from "@pult/shared-ui/radio-group";
import { Textarea } from "@pult/shared-ui/textarea";
import { PluginProviderModelPicker } from "@/components/plugin/PluginProviderModelPicker";
import { useSystemProviders } from "@/hooks/queries/system-queries";
import { useThreadDefaultExecutionOptions } from "@/hooks/queries/thread-default-execution-options-query";
import { useHandoffThread } from "@/hooks/mutations/thread-runtime-mutations";
import { useThreadHandoffPreview } from "@/hooks/queries/thread-handoff-preview-query";
import { useTranslate } from "@/lib/i18n";
import { getMutationErrorMessage } from "@/lib/mutation-errors";
import { PultHttpError } from "@/lib/sdk";
import { getThreadDisplayTitle } from "@/lib/thread-title";

export interface ThreadHandoffDialogTarget {
  thread: Thread;
}

export interface ThreadHandoffDialogProps {
  target: ThreadHandoffDialogTarget | null;
  onOpenChange: (open: boolean) => void;
  onCreated: (thread: ThreadResponse) => void;
}

export function pickHandoffProviderId(
  providerIds: readonly string[],
  sourceProviderId: string,
): string {
  return (
    providerIds.find((providerId) => providerId !== sourceProviderId) ??
    sourceProviderId
  );
}

export function buildHandoffInstructions(text: string) {
  const trimmed = text.trim();
  return trimmed.length === 0
    ? []
    : [{ type: "text" as const, text: trimmed, mentions: [] }];
}

export function ThreadHandoffDialog({
  target,
  onOpenChange,
  onCreated,
}: ThreadHandoffDialogProps) {
  return (
    <Dialog open={target !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        {target ? (
          <ThreadHandoffDialogContent
            key={target.thread.id}
            thread={target.thread}
            onOpenChange={onOpenChange}
            onCreated={onCreated}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

type EnvironmentChoice = ThreadHandoffEnvironment["type"];

function ThreadHandoffDialogContent({
  thread,
  onOpenChange,
  onCreated,
}: {
  thread: Thread;
  onOpenChange: (open: boolean) => void;
  onCreated: (thread: ThreadResponse) => void;
}) {
  const fieldId = useId();
  const t = useTranslate();
  const providersQuery = useSystemProviders();
  const sourceExecution = useThreadDefaultExecutionOptions(thread.id).data;
  const initialProviderId = pickHandoffProviderId(
    (providersQuery.data ?? []).map((provider) => provider.id),
    thread.providerId,
  );
  const [selection, setSelection] =
    useState<ExperimentalProviderModelPickerValue | null>(null);
  const value: ExperimentalProviderModelPickerValue = selection ?? {
    providerId: initialProviderId,
    model: "",
    reasoningLevel: sourceExecution?.reasoningLevel ?? "medium",
  };
  const [environment, setEnvironment] = useState<ThreadHandoffEnvironment>({
    type: "source",
  });
  const preview = useThreadHandoffPreview(thread.id, environment);
  const [instructions, setInstructions] = useState("");
  const [error, setError] = useState<string | null>(null);
  const handoff = useHandoffThread({ showErrorToast: false });
  const hasEnvironment = thread.environmentId !== null;
  const revision = preview.data?.revision;
  const canSubmit =
    !handoff.isPending &&
    !preview.loading &&
    !preview.error &&
    !preview.stale &&
    revision !== undefined &&
    providersQuery.data !== undefined &&
    value.model.length > 0;

  const submit = async () => {
    if (!canSubmit) return;
    setError(null);
    const request = {
      sourceThreadId: thread.id,
      providerId: value.providerId,
      model: value.model,
      reasoningLevel: value.reasoningLevel,
      ...(value.serviceTier === undefined
        ? {}
        : { serviceTier: value.serviceTier }),
      environment,
      expectedPreviewRevision: revision,
      input: buildHandoffInstructions(instructions),
    };
    try {
      const created = await handoff.mutateAsync(request);
      onCreated(created);
    } catch (submitError) {
      if (
        submitError instanceof PultHttpError &&
        submitError.code === "handoff_preview_stale"
      ) {
        preview.markStale();
        return;
      }
      setError(
        getMutationErrorMessage({
          error: submitError,
          fallbackMessage: t("Failed to continue in another agent."),
          lifecycleOperation: "create_thread",
        }),
      );
    }
  };

  return (
    <form
      className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("Continue in another agent")}</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {t(
            "The new thread starts with a brief from “{title}” and links back to it.",
          ).replace("{title}", () => getThreadDisplayTitle(thread))}
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-1.5">
        <span className="text-xs text-muted-foreground">{t("Agent")}</span>
        {providersQuery.isError && !providersQuery.data ? (
          <div className="flex items-center justify-between gap-2">
            <span role="alert" className="text-xs text-destructive-text">
              {t("Could not load agents.")}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void providersQuery.refetch()}
            >
              {t("Retry")}
            </Button>
          </div>
        ) : providersQuery.data === undefined ? (
          <span className="text-sm text-subtle-foreground">
            {t("Loading agents…")}
          </span>
        ) : (
          <PluginProviderModelPicker
            key={initialProviderId}
            value={value}
            disabled={handoff.isPending}
            onChange={setSelection}
            {...(thread.environmentId === null
              ? {}
              : {
                  routing: {
                    kind: "environment",
                    environmentId: thread.environmentId,
                  },
                })}
          />
        )}
      </div>
      {hasEnvironment ? (
        <RadioGroup
          value={environment.type}
          disabled={handoff.isPending}
          onValueChange={(next) => {
            setError(null);
            setEnvironment(
              next === "new-worktree" ? { type: next } : { type: "source" },
            );
          }}
          aria-label={t("Workspace for the new thread")}
          className="grid gap-2"
        >
          <span className="text-xs text-muted-foreground">
            {t("Workspace")}
          </span>
          <HandoffEnvironmentOption
            id={`${fieldId}-source`}
            value="source"
            label={t("Same environment")}
            detail={t("Keep working on the current files and changes.")}
          />
          <HandoffEnvironmentOption
            id={`${fieldId}-worktree`}
            value="new-worktree"
            label={t("New worktree")}
            detail={t("Start clean from the project's default branch.")}
          />
        </RadioGroup>
      ) : null}
      <HandoffPreview preview={preview} disabled={handoff.isPending} />
      <div className="grid gap-1.5">
        <label
          htmlFor={`${fieldId}-instructions`}
          className="text-xs text-muted-foreground"
        >
          {t("Add to the brief (optional)")}
        </label>
        <Textarea
          id={`${fieldId}-instructions`}
          value={instructions}
          onChange={(event) => setInstructions(event.target.value)}
          placeholder={t("What else should the next agent know?")}
          disabled={handoff.isPending}
          aria-describedby={`${fieldId}-note`}
          rows={2}
        />
        <p id={`${fieldId}-note`} className="text-xs text-muted-foreground">
          {t("The next agent will receive your note after the brief.")}
        </p>
      </div>
      {error === null ? null : (
        <p role="alert" className="text-xs text-destructive-text">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={handoff.isPending}
          onClick={() => onOpenChange(false)}
        >
          {t("Cancel")}
        </Button>
        <Button type="submit" disabled={!canSubmit}>
          {handoff.isPending ? t("Continuing…") : t("Continue")}
        </Button>
      </DialogFooter>
    </form>
  );
}

function HandoffPreview({
  preview,
  disabled,
}: {
  preview: ReturnType<typeof useThreadHandoffPreview>;
  disabled: boolean;
}) {
  const t = useTranslate();
  const { data, error, loading, stale, refresh } = preview;
  if (loading) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t("Preparing the brief…")}
      </p>
    );
  }
  if (error || !data) {
    return (
      <div className="flex items-center justify-between gap-2">
        <span role="alert" className="text-xs text-destructive-text">
          {t("Could not load the brief.")}
        </span>
        <Button type="button" size="sm" variant="outline" onClick={refresh}>
          {t("Retry")}
        </Button>
      </div>
    );
  }
  const { includedMessages, omittedMessages, hasSeparateFirstRequest } = data;
  const recent = includedMessages - (hasSeparateFirstRequest ? 1 : 0);
  const total = includedMessages + omittedMessages;
  return (
    <Collapsible defaultOpen className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {omittedMessages > 0 ? (
          <>
            {hasSeparateFirstRequest ? (
              <Badge variant="secondary">{t("First request")}</Badge>
            ) : null}
            <Badge variant="secondary">
              {t("{count} latest messages").replace("{count}", String(recent))}
            </Badge>
            <Badge
              variant="secondary"
              className="bg-warning/10 text-warning-text"
            >
              {t("{count} omitted").replace("{count}", String(omittedMessages))}
            </Badge>
          </>
        ) : (
          <Badge variant="secondary">
            {total === 0
              ? t("No messages to include")
              : t("All messages included")}
          </Badge>
        )}
      </div>
      {stale ? (
        <p role="alert" className="text-xs text-warning-text">
          {t("The brief may be out of date. Refresh it before continuing.")}
        </p>
      ) : null}
      <div className="flex min-w-0 items-center gap-1">
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className="group min-w-0 flex-1 justify-start bg-state-active px-2"
          >
            <Icon
              name="ChevronRight"
              className="group-aria-expanded:rotate-90"
              aria-hidden
            />
            {t("In the brief")}
            <span className="ml-auto text-xs text-muted-foreground tabular-nums">
              {t("{included} of {total}")
                .replace("{included}", String(includedMessages))
                .replace("{total}", String(total))}
            </span>
          </Button>
        </CollapsibleTrigger>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          disabled={disabled}
          aria-label={t("Refresh brief")}
          onClick={refresh}
        >
          <Icon name="RotateCcw" aria-hidden />
        </Button>
      </div>
      <CollapsibleContent
        tabIndex={0}
        role="region"
        aria-label={t("In the brief")}
        className="max-h-48 min-w-0 overflow-y-auto rounded-md px-1 text-sm whitespace-pre-wrap wrap-anywhere select-text focus-visible:outline-ring"
      >
        {data.text}
      </CollapsibleContent>
    </Collapsible>
  );
}

function HandoffEnvironmentOption({
  id,
  value,
  label,
  detail,
}: {
  id: string;
  value: EnvironmentChoice;
  label: string;
  detail: string;
}) {
  return (
    <label
      htmlFor={id}
      className="flex min-w-0 cursor-pointer items-start gap-2.5"
    >
      <RadioGroupItem id={id} value={value} className="mt-0.5 shrink-0" />
      <span className="min-w-0 space-y-0.5">
        <span className="block text-sm text-foreground">{label}</span>
        <span className="block text-xs text-subtle-foreground">{detail}</span>
      </span>
    </label>
  );
}
