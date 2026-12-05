import { useId, useState } from "react";
import type { ExperimentalProviderModelPickerValue } from "@pult/plugin-sdk";
import type { Thread } from "@pult/domain";
import type { ThreadHandoffEnvironment } from "@pult/server-contract";
import type { ThreadResponse } from "@pult/server-contract";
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
import { getMutationErrorMessage } from "@/lib/mutation-errors";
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
      <DialogContent>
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
  const [environment, setEnvironment] = useState<EnvironmentChoice>("source");
  const [instructions, setInstructions] = useState("");
  const [error, setError] = useState<string | null>(null);
  const handoff = useHandoffThread();
  const hasEnvironment = thread.environmentId !== null;
  const canSubmit =
    !handoff.isPending &&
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
      environment:
        environment === "new-worktree"
          ? ({ type: "new-worktree" } as const)
          : ({ type: "source" } as const),
      input: buildHandoffInstructions(instructions),
    };
    try {
      const created = await handoff.mutateAsync(request);
      onCreated(created);
    } catch (submitError) {
      setError(
        getMutationErrorMessage({
          error: submitError,
          fallbackMessage: "Failed to continue in another agent.",
          lifecycleOperation: "create_thread",
        }),
      );
    }
  };

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>Continue in another agent</DialogTitle>
        <DialogDescription>
          Pult writes a handoff brief from “{getThreadDisplayTitle(thread)}”:
          recent messages, open questions, changed files and the last command.
          The new thread starts from it and links back here.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-1.5">
        <span className="text-xs text-muted-foreground">Agent</span>
        {providersQuery.data === undefined ? (
          <span className="text-sm text-subtle-foreground">
            Loading agents...
          </span>
        ) : (
          <PluginProviderModelPicker
            key={initialProviderId}
            value={value}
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
          value={environment}
          onValueChange={(next) =>
            setEnvironment(next === "new-worktree" ? "new-worktree" : "source")
          }
          aria-label="Workspace for the new thread"
          className="grid gap-2"
        >
          <span className="text-xs text-muted-foreground">Workspace</span>
          <HandoffEnvironmentOption
            id={`${fieldId}-source`}
            value="source"
            label="Same environment"
            detail="Keep working on the current files and changes."
          />
          <HandoffEnvironmentOption
            id={`${fieldId}-worktree`}
            value="new-worktree"
            label="New worktree"
            detail="Start clean from the project's default branch."
          />
        </RadioGroup>
      ) : null}
      <div className="grid gap-1.5">
        <label
          htmlFor={`${fieldId}-instructions`}
          className="text-xs text-muted-foreground"
        >
          Instructions (optional)
        </label>
        <Textarea
          id={`${fieldId}-instructions`}
          value={instructions}
          onChange={(event) => setInstructions(event.target.value)}
          placeholder="What should the next agent focus on?"
          rows={3}
        />
      </div>
      {error === null ? null : (
        <p role="alert" className="text-xs text-destructive">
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
          Cancel
        </Button>
        <Button type="submit" disabled={!canSubmit}>
          {handoff.isPending ? "Continuing..." : "Continue"}
        </Button>
      </DialogFooter>
    </form>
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
