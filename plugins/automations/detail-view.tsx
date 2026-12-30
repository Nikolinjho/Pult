import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { observeSharedResize } from "@/lib/shared-resize-observer";
import type { ReactNode, UIEvent } from "react";
import type {
  AgentEnvironment,
  AutomationDetailResponse,
  AutomationExecution,
  AutomationResponse,
  AutomationRunResponse,
  AgentExecutionUpdate,
} from "./src/rpc-types";
import {
  experimental_PermissionModePicker as PermissionModePicker,
  experimental_ProviderIcon as ProviderIcon,
  experimental_ProviderModelPicker as ProviderModelPicker,
  type ExperimentalProviderModelPickerRouting,
  type ExperimentalProviderModelPickerValue,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { HOVER_REVEAL_NO_HOVER_VISIBLE_CLASS } from "@/components/ui/hover-reveal";
import { DelayedLoading } from "@/components/ui/delayed-loading";
import { Icon, type IconName } from "@/components/ui/icon";
import {
  ResourceActionButton,
  ResourceActivitySection,
  ResourceDefinitionSection,
  ResourceDetailCollection,
  ResourceDetailPage,
  ResourceDetailPanel,
  ResourcePromptPreview,
  ResourceDetailStack,
  ResourceMeta,
} from "@/components/ui/resource-list";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { OptionDisplay } from "@/components/ui/option-display";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn, formatHomePathForDisplay } from "@/lib/utils";
import {
  formatScheduleStatusLabel,
  scheduleLabels,
  getOneShotLifecycle,
  oneShotLifecycleAllowsToggle,
  PERSONAL_PROJECT_ID,
} from "./lib/format-schedule";
import {
  AutomationMetadataItem,
  automationErrorMessage,
  automationScheduleItems,
} from "./metadata";
import {
  RunStatusIcon,
  RunTimingChart,
  runLabels,
  runSkipReason,
  runTiming,
} from "./run-timing";
import { EventCheckSection, eventCheckLabels } from "./event-check-section";
import { AutomationActionsMenu } from "./actions-menu";

interface AutomationRunsViewState {
  runs: readonly AutomationRunResponse[];
  nextCursor: string | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  loadMore: () => void;
  retry: () => void;
}

interface AutomationDetailViewProps {
  automation: AutomationDetailResponse;
  projectLabel: string;
  runsState: AutomationRunsViewState;
  language?: "en" | "ru";
  actionPending: boolean;
  editing: boolean;
  onToggle: (enabled: boolean) => void;
  onEdit: () => void;
  onEditEventCheck: () => void;
  onCancelEdit: () => void;
  onUpdateAgent: (update: AgentExecutionUpdate) => Promise<void>;
  onRunNow: () => void;
  onDelete: () => void;
  onOpenThread: (threadId: string) => void;
  footer?: ReactNode;
}

function providerModelValue(
  execution: Extract<AutomationExecution, { mode: "agent" }>,
): ExperimentalProviderModelPickerValue {
  return {
    providerId: execution.providerId,
    model: execution.model,
    reasoningLevel: execution.reasoningLevel,
    ...(execution.serviceTier === undefined
      ? {}
      : { serviceTier: execution.serviceTier }),
  };
}

function providerModelRouting(
  environment: AgentEnvironment,
): ExperimentalProviderModelPickerRouting | undefined {
  if (environment.type === "reuse") {
    return { kind: "environment", environmentId: environment.environmentId };
  }
  if (environment.type === "host" && environment.hostId !== undefined) {
    return { kind: "host", hostId: environment.hostId };
  }
  return undefined;
}

function ignoreProviderModelChange(): void {}
function ignorePermissionModeChange(): void {}

interface AutomationLifecycleControlProps {
  checked: boolean;
  disabled?: boolean;
  disabledReason?: string;
  label: string;
  onCheckedChange: (checked: boolean) => void;
}

export function AutomationLifecycleControl({
  checked,
  disabled = false,
  disabledReason,
  label,
  onCheckedChange,
}: AutomationLifecycleControlProps) {
  const control = (
    <Switch
      checked={checked}
      disabled={disabled}
      aria-label={label}
      onCheckedChange={onCheckedChange}
    />
  );

  if (!disabled || disabledReason === undefined) return control;

  return (
    <TooltipProvider delayDuration={250}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className="inline-flex cursor-not-allowed rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            tabIndex={0}
            aria-label={
              label === disabledReason ? label : `${label}. ${disabledReason}`
            }
          >
            {control}
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-64">
          {disabledReason}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function automationIconName(automation: AutomationResponse): IconName {
  if (automation.trigger.triggerType === "event") return "Eye";
  return automation.execution.mode === "script"
    ? "ComputerTerminal01"
    : "Calendar";
}

function automationBodyLabel(execution: AutomationExecution): string {
  if (execution.mode === "agent") return "Prompt";
  return "Script";
}

const SCRIPT_SCROLLBAR_IDLE_DELAY_MS = 600;

export function AutomationScriptContent({ content }: { content: string }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollbarIdleTimeoutRef = useRef<number | null>(null);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);

  useLayoutEffect(() => {
    const scrollArea = scrollRef.current;
    if (!scrollArea) return;

    const readHasMoreBelow = () =>
      scrollArea.scrollTop + scrollArea.clientHeight <
      scrollArea.scrollHeight - 1;
    setHasMoreBelow(readHasMoreBelow());

    const unobserve =
      typeof ResizeObserver === "undefined"
        ? null
        : observeSharedResize(scrollArea, {
            read: readHasMoreBelow,
            write: setHasMoreBelow,
          });

    return () => {
      unobserve?.();
      if (scrollbarIdleTimeoutRef.current !== null) {
        window.clearTimeout(scrollbarIdleTimeoutRef.current);
      }
    };
  }, [content]);

  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    const scrollArea = event.currentTarget;
    setHasMoreBelow(
      scrollArea.scrollTop + scrollArea.clientHeight <
        scrollArea.scrollHeight - 1,
    );
    scrollArea.dataset.scrollbarScrolling = "true";
    if (scrollbarIdleTimeoutRef.current !== null) {
      window.clearTimeout(scrollbarIdleTimeoutRef.current);
    }
    scrollbarIdleTimeoutRef.current = window.setTimeout(() => {
      scrollbarIdleTimeoutRef.current = null;
      scrollArea.removeAttribute("data-scrollbar-scrolling");
    }, SCRIPT_SCROLLBAR_IDLE_DELAY_MS);
  };

  return (
    <div className="relative isolate min-w-0">
      <div
        ref={scrollRef}
        role="region"
        aria-label="Script contents"
        tabIndex={0}
        data-automation-script-scroll=""
        onScroll={handleScroll}
        className="transient-scrollbar max-h-64 min-w-0 overflow-auto px-3 py-3 focus-visible:-outline-offset-2"
      >
        <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed [overflow-wrap:anywhere]">
          {content}
        </pre>
      </div>
      {hasMoreBelow ? (
        <div
          aria-hidden
          data-automation-script-fade="below"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-6 bg-gradient-to-b from-transparent to-background"
        />
      ) : null}
    </div>
  );
}

function AutomationEnvironmentVariables({
  environment,
}: {
  environment: Record<string, string>;
}) {
  const names = Object.keys(environment).sort();
  if (names.length === 0) return null;
  const label = `${names.length} env ${names.length === 1 ? "var" : "vars"}`;

  return (
    <TooltipProvider delayDuration={250}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className="inline-flex items-center gap-1.5"
            tabIndex={0}
            aria-label={`${names.length} environment ${names.length === 1 ? "variable" : "variables"}: ${names.join(", ")}`}
          >
            <Icon name="Code" className="size-3.5" aria-hidden />
            {label}
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-80">
          {names.join(", ")}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function automationEnvironmentLabel(
  execution: Extract<AutomationExecution, { mode: "agent" }>,
): string {
  const environment = execution.environment;
  if (environment.type === "reuse") return "Reuse environment";
  if (environment.type === "project-default") return "Project default";
  if (environment.workspace.type === "managed-worktree") return "New worktree";
  if (environment.workspace.type === "personal") return "Personal workspace";
  return environment.workspace.path == null
    ? "Workspace"
    : formatHomePathForDisplay(environment.workspace.path);
}

function automationEnvironmentCompactLabel(
  execution: Extract<AutomationExecution, { mode: "agent" }>,
): string {
  if (execution.targetThreadId !== undefined) return "Thread";
  const environment = execution.environment;
  if (environment.type === "reuse") return "Reuse environment";
  if (environment.type === "project-default") return "Default";
  if (environment.workspace.type === "managed-worktree") return "Worktree";
  if (environment.workspace.type === "personal") return "Personal workspace";
  return environment.workspace.path === null
    ? "Workspace"
    : formatHomePathForDisplay(environment.workspace.path);
}

function AutomationEnvironmentIcon({
  execution,
}: {
  execution: Extract<AutomationExecution, { mode: "agent" }>;
}) {
  const className = "size-3.5 shrink-0";
  if (execution.targetThreadId !== undefined) {
    return <Icon name="MessageSquare" className={className} aria-hidden />;
  }
  const environment = execution.environment;
  if (environment.type === "reuse") {
    return <Icon name="Folder02" className={className} aria-hidden />;
  }
  if (environment.type === "project-default") {
    return <Icon name="Folder" className={className} aria-hidden />;
  }
  const providers = {
    personal: { id: "personal-workspace", fallback: "Folder" },
    "managed-worktree": { id: "git-worktree", fallback: "FolderGit" },
    unmanaged: { id: "project-checkout", fallback: "Laptop" },
  } as const;
  const provider = providers[environment.workspace.type];
  return (
    <ProviderIcon
      providerKind="environment"
      provider={{ id: provider.id }}
      fallback={provider.fallback}
      className={className}
    />
  );
}

function isSilentRun(run: AutomationRunResponse): boolean {
  return (
    run.status === "succeeded" &&
    run.runMode === "script" &&
    (run.output === null || run.output.trim().length === 0)
  );
}

export function RunRow({
  run,
  language = "en",
  selected = false,
  onOpenThread,
}: {
  run: AutomationRunResponse;
  language?: "en" | "ru";
  selected?: boolean;
  onOpenThread: (threadId: string) => void;
}) {
  const timing = runTiming(run, language);
  const skipReason = runSkipReason(run, language);
  const silent = isSilentRun(run);
  const showOutput =
    run.error !== null ||
    (run.runMode === "script" && (run.output !== null || silent));
  const running = run.status === "running";
  const openable = run.runMode === "agent" && run.threadId !== null;
  const RowTag = openable ? "button" : "div";
  const line = (
    <RowTag
      {...(openable
        ? {
            type: "button" as const,
            "aria-label": [
              run.event?.title,
              timing.status,
              timing.rowTime,
              timing.manualText,
              timing.durationText,
              skipReason,
            ]
              .filter(Boolean)
              .join(", "),
            onClick: () => onOpenThread(run.threadId!),
          }
        : {})}
      className={cn(
        "group/run flex w-full min-w-0 items-center gap-2.5 rounded-sm px-2 py-1.5 text-left",
        openable &&
          "cursor-pointer hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default",
        running && "bg-surface-recessed/40",
        selected && "bg-surface-selected",
      )}
      aria-current={selected || undefined}
    >
      <RunStatusIcon status={run.status} language={language} />
      <span
        className={cn(
          "min-w-0 text-sm tabular-nums",
          run.event === null ? "max-w-1/2" : "flex-1 truncate",
          selected && "underline underline-offset-2",
          running ? "text-muted-foreground" : "text-foreground",
        )}
        title={run.event?.title}
      >
        {run.event?.title ?? timing.rowTime}
      </span>
      <span
        className={cn(
          "min-w-0 text-xs tabular-nums [overflow-wrap:anywhere]",
          run.event === null ? "flex-1" : "max-w-1/2 text-right",
          running
            ? "animate-shine text-muted-foreground"
            : "text-subtle-foreground",
        )}
      >
        {[
          run.event === null ? null : timing.rowTime,
          timing.manualText,
          running
            ? `${timing.status}…`
            : (timing.durationText ?? timing.status),
          skipReason,
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
      {openable ? (
        <Icon
          name="ChevronRight"
          className={cn(
            "size-3.5 shrink-0 text-subtle-foreground opacity-0 transition-opacity group-hover/run:opacity-100 group-focus-visible/run:opacity-100",
            HOVER_REVEAL_NO_HOVER_VISIBLE_CLASS,
          )}
          aria-hidden
        />
      ) : null}
    </RowTag>
  );
  return (
    <div className="overflow-hidden rounded-sm">
      {line}
      {showOutput ? (
        <pre
          className={cn(
            "mx-2 mb-2 whitespace-pre-wrap rounded-md bg-surface-recessed/70 px-3 py-2 font-mono text-xs leading-relaxed [overflow-wrap:anywhere]",
            run.error === null ? "text-foreground" : "text-destructive-text",
            silent && run.error === null && "italic text-subtle-foreground",
          )}
        >
          {run.error ??
            (silent ? runLabels[language].silent : (run.output ?? ""))}
        </pre>
      ) : null}
    </div>
  );
}

function RunHistory({
  runs,
  language,
  onOpenThread,
}: {
  runs: readonly AutomationRunResponse[];
  language: "en" | "ru";
  onOpenThread: (threadId: string) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const recent = runs.slice(0, 10);
  const selected = recent.find((run) => run.id === selectedId) ?? recent[0];

  return (
    <>
      <RunTimingChart
        runs={recent}
        language={language}
        selectedId={selected.id}
        onSelect={setSelectedId}
      />
      {runs.map((run) => (
        <RunRow
          key={run.id}
          run={run}
          language={language}
          selected={run.id === selected.id}
          onOpenThread={onOpenThread}
        />
      ))}
    </>
  );
}

export function AgentAutomationDefinition({
  execution,
  editing,
  personalProject,
  projectContextLabel,
  pending,
  onCancel,
  onUpdate,
}: {
  execution: Extract<AutomationExecution, { mode: "agent" }>;
  editing: boolean;
  personalProject: boolean;
  projectContextLabel: string;
  pending: boolean;
  onCancel: () => void;
  onUpdate: (update: AgentExecutionUpdate) => Promise<void>;
}) {
  const [prompt, setPrompt] = useState(execution.prompt);
  const [providerModel, setProviderModel] = useState(() =>
    providerModelValue(execution),
  );
  const [permissionMode, setPermissionMode] = useState(
    execution.permissionMode,
  );
  useEffect(() => {
    setPrompt(execution.prompt);
    setProviderModel(providerModelValue(execution));
    setPermissionMode(execution.permissionMode);
    // oxlint-disable-next-line react/exhaustive-deps
  }, [
    execution.model,
    execution.permissionMode,
    execution.prompt,
    execution.providerId,
    execution.reasoningLevel,
    execution.serviceTier,
  ]);
  const pickerRouting = providerModelRouting(execution.environment);
  const trimmedPrompt = prompt.trim();
  const dirty =
    prompt !== execution.prompt ||
    providerModel.providerId !== execution.providerId ||
    providerModel.model !== execution.model ||
    providerModel.reasoningLevel !== execution.reasoningLevel ||
    providerModel.serviceTier !== execution.serviceTier ||
    permissionMode !== execution.permissionMode;
  const promptFooter = (
    <div
      data-automation-prompt-footer=""
      className="flex min-h-6 min-w-0 items-center justify-between gap-2 border-t border-border/70 px-3.5 py-1.5 text-xs text-muted-foreground"
    >
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
        {!personalProject ? (
          <OptionDisplay
            label="Project"
            value={projectContextLabel}
            compactValue={projectContextLabel}
            leading={
              <Icon name="Folder" className="size-3.5 shrink-0" aria-hidden />
            }
            className="shrink-0"
          />
        ) : null}
        <OptionDisplay
          label="Environment"
          value={
            execution.targetThreadId !== undefined
              ? "Existing thread"
              : automationEnvironmentLabel(execution)
          }
          compactValue={automationEnvironmentCompactLabel(execution)}
          leading={<AutomationEnvironmentIcon execution={execution} />}
        />
      </div>
      {editing ? (
        <PermissionModePicker
          providerId={providerModel.providerId}
          value={permissionMode}
          onChange={setPermissionMode}
          {...(pickerRouting === undefined ? {} : { routing: pickerRouting })}
          disabled={pending}
          className="h-6 shrink-0"
        />
      ) : (
        <PermissionModePicker
          providerId={execution.providerId}
          value={execution.permissionMode}
          onChange={ignorePermissionModeChange}
          {...(pickerRouting === undefined ? {} : { routing: pickerRouting })}
          disabled
          className="h-6 shrink-0"
        />
      )}
    </div>
  );

  const promptBox = editing ? (
    <form
      className="overflow-hidden rounded-xl border border-border bg-background"
      onSubmit={(event) => {
        event.preventDefault();
        if (!dirty || trimmedPrompt.length === 0) return;
        void onUpdate({
          prompt: trimmedPrompt,
          providerId: providerModel.providerId,
          model: providerModel.model,
          reasoningLevel: providerModel.reasoningLevel,
          serviceTier: providerModel.serviceTier ?? null,
          permissionMode,
        });
      }}
    >
      <Textarea
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        aria-label="Automation prompt"
        disabled={pending}
        className="min-h-28 resize-none border-0 bg-transparent px-4 pb-1 pr-14 pt-3 text-sm leading-relaxed shadow-none focus-visible:ring-inset"
      />
      <div
        data-automation-prompt-action-row=""
        className="flex min-w-0 shrink-0 flex-wrap items-center gap-3 pb-2 pl-3.5 pr-2 pt-1.5"
      >
        <div className="flex min-w-0 flex-auto items-center gap-1">
          <ProviderModelPicker
            value={providerModel}
            onChange={setProviderModel}
            {...(pickerRouting === undefined ? {} : { routing: pickerRouting })}
            allowProviderChange={execution.targetThreadId === undefined}
            disabled={pending}
            className="h-6 max-w-full"
          />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto shrink-0"
          disabled={pending || dirty}
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          className="shrink-0"
          disabled={pending || !dirty || trimmedPrompt.length === 0}
        >
          <Icon name="Check" className="size-3.5" aria-hidden />
          Save Prompt
        </Button>
      </div>
      {promptFooter}
    </form>
  ) : (
    <ResourcePromptPreview
      disabled
      className="rounded-none border-0 bg-transparent [overflow-wrap:anywhere]"
      context={[
        {
          label: (
            <ProviderModelPicker
              value={providerModelValue(execution)}
              onChange={ignoreProviderModelChange}
              {...(pickerRouting === undefined
                ? {}
                : { routing: pickerRouting })}
              disabled
              className="h-6 max-w-full"
            />
          ),
        },
      ]}
    >
      {execution.prompt}
    </ResourcePromptPreview>
  );

  return (
    <div data-promptbox-shell="" className="min-w-0">
      {editing ? (
        promptBox
      ) : (
        <div
          data-automation-prompt-readonly-shell=""
          className="overflow-hidden rounded-xl border border-border bg-surface-recessed/55"
        >
          {promptBox}
          {promptFooter}
        </div>
      )}
    </div>
  );
}

export function ScriptAutomationDefinition({
  execution,
}: {
  execution: Extract<AutomationDetailResponse["execution"], { mode: "script" }>;
}) {
  const { resolvedWorkingDirectory } = execution;
  const workingDirectoryLabel =
    resolvedWorkingDirectory === null
      ? "Working directory unavailable"
      : formatHomePathForDisplay(resolvedWorkingDirectory);
  const workingDirectoryAriaLabel =
    resolvedWorkingDirectory === null
      ? workingDirectoryLabel
      : `Working directory: ${workingDirectoryLabel}`;
  return (
    <ResourceDetailPanel
      surface="flat"
      className="rounded-md border border-border bg-background"
    >
      {execution.script ? (
        <AutomationScriptContent content={execution.script} />
      ) : (
        <div className="px-3 py-3 text-xs text-muted-foreground">
          Script content unavailable.
        </div>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border bg-surface-recessed/55 px-3 py-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Icon name="ComputerTerminal01" className="size-3.5" aria-hidden />
          {execution.interpreter ?? "bash"}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Icon name="Clock" className="size-3.5" aria-hidden />
          {Math.round(execution.timeoutMs / 1000)}s timeout
        </span>
        <span
          className="inline-flex min-w-0 items-center gap-1.5"
          aria-label={workingDirectoryAriaLabel}
          title={workingDirectoryLabel}
        >
          <Icon name="Folder" className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {workingDirectoryLabel}
          </span>
        </span>
        {execution.env ? (
          <AutomationEnvironmentVariables environment={execution.env} />
        ) : null}
      </div>
    </ResourceDetailPanel>
  );
}

export function AutomationDetailView({
  automation,
  projectLabel,
  runsState,
  language = "en",
  actionPending,
  editing,
  onToggle,
  onEdit,
  onEditEventCheck,
  onCancelEdit,
  onUpdateAgent,
  onRunNow,
  onDelete,
  onOpenThread,
  footer,
}: AutomationDetailViewProps) {
  const oneShotLifecycle = getOneShotLifecycle({
    enabled: automation.enabled,
    trigger: automation.trigger,
    runCount: automation.runCount,
    lastRunStatus: automation.lastRunStatus,
  });
  const requiresPrompt =
    automation.execution.mode === "agent" && automation.execution.prompt === "";
  const lifecycleLocked =
    requiresPrompt || !oneShotLifecycleAllowsToggle(oneShotLifecycle);
  const labels = scheduleLabels[language];
  const lifecycleDisabledReason = requiresPrompt
    ? labels.missingPrompt
    : lifecycleLocked
      ? oneShotLifecycle === "expired"
        ? labels.missed
        : labels.alreadyRan
      : undefined;
  const bodyLabel = automationBodyLabel(automation.execution);
  const execution = automation.execution;
  const projectContextLabel = projectLabel;
  const personalProject = automation.projectId === PERSONAL_PROJECT_ID;
  const errorMessage = automationErrorMessage(automation);
  const t = runLabels[language];
  const hasRuns = runsState.runs.length > 0;
  const eventLabels =
    automation.trigger.triggerType === "event"
      ? eventCheckLabels[language]
      : null;

  return (
    <ResourceDetailPage
      leading={
        <Icon
          name={automationIconName(automation)}
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden
        />
      }
      title={
        <span className="whitespace-normal [overflow-wrap:anywhere]">
          {automation.name}
        </span>
      }
      metadata={
        <>
          <ResourceMeta
            items={[
              <AutomationMetadataItem
                icon="Folder"
                iconLabel={
                  personalProject
                    ? `Project: ${projectContextLabel}`
                    : "Project"
                }
                wrap
                title={projectContextLabel}
              >
                {projectContextLabel}
              </AutomationMetadataItem>,
              ...automationScheduleItems(automation, "detail", language),
            ]}
          />
          {errorMessage !== null ? (
            <p
              data-automation-error=""
              role="status"
              className="mt-1.5 flex min-w-0 items-start gap-1.5 text-destructive-text"
            >
              <Icon
                name="CircleX"
                className="mt-px size-3.5 shrink-0"
                aria-hidden
              />
              <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
                {errorMessage}
              </span>
            </p>
          ) : null}
        </>
      }
      lifecycleControl={
        <AutomationLifecycleControl
          checked={automation.enabled}
          disabled={actionPending || lifecycleLocked}
          disabledReason={lifecycleDisabledReason}
          label={
            requiresPrompt
              ? labels.missingPrompt
              : lifecycleLocked
                ? formatScheduleStatusLabel(automation, language)
                : automation.enabled
                  ? labels.pause
                  : labels.resume
          }
          onCheckedChange={onToggle}
        />
      }
      overflowMenu={
        <AutomationActionsMenu
          name={automation.name}
          pending={actionPending}
          runLabel={eventLabels?.checkNow}
          runDisabledReason={
            requiresPrompt
              ? "Add a prompt before running this automation."
              : undefined
          }
          onRunNow={onRunNow}
          onDelete={onDelete}
        />
      }
    >
      <ResourceDetailStack>
        <ResourceDefinitionSection
          label={bodyLabel}
          actions={
            <ResourceActionButton
              label={
                execution.mode === "agent" ? "Edit prompt" : "Edit with chat"
              }
              tooltipLabel={
                execution.mode === "agent" ? "Edit prompt" : "Edit with chat"
              }
              icon="Edit"
              disabled={editing}
              onClick={onEdit}
            />
          }
        >
          {execution.mode === "agent" ? (
            <AgentAutomationDefinition
              execution={execution}
              editing={editing}
              pending={actionPending}
              personalProject={personalProject}
              projectContextLabel={projectContextLabel}
              onCancel={onCancelEdit}
              onUpdate={onUpdateAgent}
            />
          ) : (
            <ScriptAutomationDefinition execution={execution} />
          )}
        </ResourceDefinitionSection>

        {automation.trigger.triggerType === "event" ? (
          <EventCheckSection
            trigger={automation.trigger}
            eventCheck={automation.eventCheck}
            language={language}
            onEdit={onEditEventCheck}
          >
            <ScriptAutomationDefinition execution={automation.trigger.check} />
          </EventCheckSection>
        ) : null}

        <ResourceActivitySection label={t.runs}>
          <ResourceDetailCollection className="divide-border/60 empty:hidden">
            {runsState.error !== null ? (
              <div
                data-automation-runs-state="error"
                className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-2 py-1.5 text-left text-sm"
              >
                <span
                  role="alert"
                  className="flex min-w-0 items-center gap-1.5 py-1.5 text-destructive-text"
                >
                  <Icon
                    name="CircleX"
                    className="size-3.5 shrink-0"
                    aria-hidden
                  />
                  {hasRuns ? t.refreshError : t.unavailableRuns}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={runsState.retry}
                >
                  {t.retry}
                </Button>
              </div>
            ) : null}
            {hasRuns ? (
              <RunHistory
                runs={runsState.runs}
                language={language}
                onOpenThread={onOpenThread}
              />
            ) : runsState.loading ? (
              <DelayedLoading>
                <div
                  data-automation-runs-state="loading"
                  role="status"
                  aria-label={t.loading}
                  className="flex min-w-0 items-center gap-2.5 px-2 py-2.5 motion-reduce:[&_.animate-pulse]:animate-none"
                >
                  <Skeleton className="size-3.5 shrink-0 rounded-full" />
                  <Skeleton className="h-3 w-28 rounded-sm" />
                  <Skeleton className="h-3 w-10 rounded-sm" />
                </div>
              </DelayedLoading>
            ) : runsState.error === null ? (
              <div
                data-automation-runs-state="empty"
                className="flex min-w-0 flex-col items-center gap-2 px-2 py-3 text-center text-sm"
              >
                <span className="text-muted-foreground">{t.empty}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={actionPending || requiresPrompt}
                  onClick={onRunNow}
                >
                  <Icon name="Play" className="size-3.5" aria-hidden />
                  {eventLabels?.checkNow ?? t.runNow}
                </Button>
              </div>
            ) : null}
          </ResourceDetailCollection>
          {hasRuns && runsState.nextCursor !== null ? (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={runsState.loading || runsState.loadingMore}
                onClick={runsState.loadMore}
              >
                {runsState.loadingMore ? t.loadingMore : t.loadMore}
              </Button>
            </div>
          ) : null}
        </ResourceActivitySection>
      </ResourceDetailStack>
      {footer}
    </ResourceDetailPage>
  );
}
