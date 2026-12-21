import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";
import {
  activityIconClass,
  activityMetaClass,
  activityRowClass,
  activityTextClass,
  type ActivityRowState,
} from "@/components/ui/activity-row-styles";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { observeSharedResize } from "@/lib/shared-resize-observer";
import { cn } from "@/lib/utils";
import {
  PROMPT_STACK_DISCLOSURE_TRIGGER_CLASS,
  PromptStackCollapseRow,
  PromptStackCountSlot,
  PromptStackChevron,
  PromptStackPeekLayers,
  useDisclosureFocusHandoff,
} from "@/components/ui/prompt-stack-disclosure";
import { Skeleton } from "@/components/ui/skeleton";
import {
  WorkflowPhaseStrip,
  WorkflowProgress,
  WorkflowStatusPill,
  type WorkflowProgressAgent,
  type WorkflowProgressAgentState,
  type WorkflowProgressSnapshot,
  type WorkflowStatusPillState,
} from "@/components/ui/workflow-progress";
import {
  experimental_useAppPanel,
  definePluginApp,
  usePultNavigate,
  useComposer,
  experimental_useRpcMutation,
  experimental_useRpcQuery,
  experimental_useUiPreference,
  type PluginMessageDirectiveProps,
  type ExperimentalThreadActionTabProps,
} from "@pult/plugin-sdk/app";
import {
  workflowUiRpcContract,
  type WorkflowCallView,
  type WorkflowRunView,
} from "./ui-contract.js";

type RunLoadState =
  | { status: "loading" }
  | {
      status: "ready";
      run: WorkflowRunView | null;
      refreshError: string | null;
    }
  | { status: "error"; message: string };

interface SharedWorkflowView {
  callsById: ReadonlyMap<string, WorkflowCallView>;
  currentPhaseIndex?: number;
  progress: WorkflowProgressSnapshot;
}

function useRussian() {
  return experimental_useUiPreference("appearance.language") === "ru";
}

const WORKFLOW_STEPS_CLASS = cn(
  "min-w-0 [overflow-wrap:anywhere] [&_.truncate]:whitespace-normal [&_.whitespace-nowrap]:whitespace-normal",
  "[&_.ml-auto]:max-w-1/2 [&_.ring-1]:ring-0",
  "[&_[class~='text-destructive/80']]:text-destructive-text [&_.font-mono]:text-subtle-foreground",
  "motion-reduce:[&_.transition-transform]:transition-none motion-reduce:[&_.animate-spin]:animate-none",
);
const WORKFLOW_PANEL_ACTION_ID = "workflow-run";
const WORKFLOW_CARD_ROW_HEIGHT = 32;
const WORKFLOW_HEADER_BUTTON_CLASS =
  "flex min-h-8 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-none bg-transparent px-3 py-1.5 text-xs text-foreground transition-colors hover:bg-background/80 focus-visible:-outline-offset-2";
const WORKFLOW_OPEN_BUTTON_CLASS =
  "flex min-h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-none border-l border-border/35 bg-transparent text-muted-foreground transition-colors hover:text-foreground focus-visible:-outline-offset-2";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireRunId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const runId = value.trim();
  return /^wfr_[0-9a-f-]+$/i.test(runId) ? runId : null;
}

function directiveRunId(
  attributes: Readonly<Record<string, string>>,
): string | null {
  if (Object.keys(attributes).some((key) => key !== "run")) return null;
  return requireRunId(attributes.run);
}

function panelRunId(params: unknown): string | null | undefined {
  if (params === null) return null;
  if (!isRecord(params) || Object.keys(params).some((key) => key !== "runId")) {
    return undefined;
  }
  return requireRunId(params.runId) ?? undefined;
}

function isRunActive(run: WorkflowRunView): boolean {
  return run.status === "queued" || run.status === "running";
}

function runTerminalState(
  run: WorkflowRunView,
): "completed" | "failed" | "cancelled" | undefined {
  switch (run.status) {
    case "succeeded":
      return "completed";
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
    case "queued":
    case "running":
      return undefined;
  }
}

function settledAgentCount(agents: readonly WorkflowProgressAgent[]): number {
  return agents.filter(
    (agent) =>
      agent.state === "done" ||
      agent.state === "failed" ||
      agent.state === "skipped" ||
      agent.state === "cancelled",
  ).length;
}

function agentCountLabel(
  agents: readonly WorkflowProgressAgent[],
  ru: boolean,
) {
  const count = `${settledAgentCount(agents)}/${agents.length}`;
  return ru ? `Агенты ${count}` : `${count} agents`;
}

function runPillState(
  status: WorkflowRunView["status"],
): WorkflowStatusPillState | null {
  switch (status) {
    case "queued":
      return "queued";
    case "running":
      return null;
    case "succeeded":
      return "completed";
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
  }
}

function WorkflowRunStatus({ status }: { status: WorkflowRunView["status"] }) {
  const state = runPillState(status);
  if (state === null) return null;
  return (
    <WorkflowStatusPill
      state={state}
      className={cn(
        "text-xs",
        state === "completed" && "bg-background text-success-foreground",
      )}
    />
  );
}

function runActivityState(run: WorkflowRunView): ActivityRowState {
  switch (run.status) {
    case "queued":
    case "running":
      return "active";
    case "succeeded":
      return "completed";
    case "failed":
      return "failed";
    case "cancelled":
      return "muted";
  }
}

function formatDuration(startedAt: number, finishedAt: number, ru: boolean) {
  const durationMs = Math.max(0, finishedAt - startedAt);
  const totalSeconds = Math.round(durationMs / 1_000);
  const unit = ru
    ? { h: " ч", m: " мин", s: " с" }
    : { h: "h", m: "m", s: "s" };
  if (totalSeconds < 60) return `${totalSeconds}${unit.s}`;
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return [
    hours > 0 ? `${hours}${unit.h}` : null,
    minutes > 0 ? `${minutes}${unit.m}` : null,
    seconds > 0 ? `${seconds}${unit.s}` : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" ");
}

function useNow(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const interval = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, [ticking]);
  return now;
}

function WorkflowDuration({ startedAt }: { startedAt: number }) {
  const ru = useRussian();
  const elapsed = useNow(true) - startedAt;
  if (elapsed <= 1_000) return null;
  return <>{formatDuration(0, elapsed, ru)}</>;
}

function RunDuration({
  startedAt,
  finishedAt,
}: {
  startedAt: number;
  finishedAt: number | null;
}) {
  const ru = useRussian();
  const now = useNow(finishedAt === null);
  return <>{formatDuration(startedAt, finishedAt ?? now, ru)}</>;
}

function readScrollOverflow(element: HTMLElement): {
  above: boolean;
  below: boolean;
} {
  const scrollRange = element.scrollHeight - element.clientHeight;
  const scrollTop = Math.max(0, Math.min(scrollRange, element.scrollTop));
  return {
    above: scrollTop > 1,
    below: scrollTop < scrollRange - 1,
  };
}

function WorkflowDetailScroll(props: ComponentProps<typeof WorkflowProgress>) {
  const ru = useRussian();
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({ above: false, below: false });
  const applyOverflow = useCallback(
    (nextOverflow: { above: boolean; below: boolean }) =>
      setOverflow((currentOverflow) =>
        currentOverflow.above === nextOverflow.above &&
        currentOverflow.below === nextOverflow.below
          ? currentOverflow
          : nextOverflow,
      ),
    [],
  );
  const updateOverflow = useCallback(() => {
    const element = scrollRef.current;
    if (element === null) return;
    applyOverflow(readScrollOverflow(element));
  }, [applyOverflow]);

  useEffect(() => {
    updateOverflow();
    const element = scrollRef.current;
    const content = contentRef.current;
    if (element === null || content === null) return;
    return observeSharedResize([element, content], {
      read: () => readScrollOverflow(element),
      write: applyOverflow,
    });
  }, [updateOverflow, applyOverflow]);

  return (
    <div className="relative isolate min-w-0" data-detail-scroll="base">
      <div
        ref={scrollRef}
        onScroll={updateOverflow}
        data-detail-scroll-area="base"
        role="region"
        aria-label={ru ? "Этапы" : "Phases"}
        tabIndex={overflow.above || overflow.below ? 0 : undefined}
        className="max-h-[288px] min-w-0 overflow-auto overscroll-contain px-2.5 py-2 focus-visible:-outline-offset-2"
      >
        <div ref={contentRef} className={WORKFLOW_STEPS_CLASS}>
          <WorkflowProgress {...props} />
        </div>
      </div>
      {overflow.above ? (
        <div
          aria-hidden
          data-detail-scroll-fade="above"
          className="pointer-events-none absolute inset-x-0 top-0 z-10 h-6 bg-gradient-to-b from-background to-transparent"
        />
      ) : null}
      {overflow.below ? (
        <div
          aria-hidden
          data-detail-scroll-fade="below"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-6 bg-gradient-to-t from-background to-transparent"
        />
      ) : null}
    </div>
  );
}

function shortModelName(model: string): string {
  return model.replace(/^claude-/, "").replace(/-\d{8}$/, "");
}

function workflowAgentState(
  status: WorkflowCallView["status"],
): WorkflowProgressAgentState {
  switch (status) {
    case "queued":
      return "queued";
    case "running":
      return "running";
    case "succeeded":
      return "done";
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
  }
}

function buildSharedWorkflowView(
  run: WorkflowRunView,
  ru: boolean,
): SharedWorkflowView {
  const phases = run.phases.map((phase, index) => ({
    index: index + 1,
    title: phase.title,
  }));
  const otherWorkIndex =
    run.unphasedCalls.length === 0 ? null : phases.length + 1;
  const phaseIndexByTitle = new Map(
    phases.map((phase) => [phase.title, phase.index] as const),
  );
  if (otherWorkIndex !== null) {
    phases.push({
      index: otherWorkIndex,
      title: ru ? "Другие задачи" : "Other work",
    });
  }
  const calls = [
    ...run.phases.flatMap((phase) => phase.calls),
    ...run.unphasedCalls,
  ].sort((left, right) => left.index - right.index);
  const callsById = new Map(calls.map((call) => [call.id, call] as const));
  const agents: WorkflowProgressAgent[] = calls.map((call) => ({
    id: call.id,
    actionable: call.childThreadId !== null,
    index: call.index + 1,
    label: call.label,
    state: workflowAgentState(call.status),
    model: call.model,
    attempt: call.providerRetryAttempts + call.repairAttempts + 1,
    cached: call.cached,
    lastProgressAt: call.finishedAt ?? call.startedAt ?? call.createdAt,
    phaseIndex:
      call.phase === null
        ? (otherWorkIndex ?? undefined)
        : phaseIndexByTitle.get(call.phase),
    error: call.error ?? undefined,
    durationMs:
      call.startedAt !== null && call.finishedAt !== null
        ? Math.max(0, call.finishedAt - call.startedAt)
        : undefined,
    metadata: [call.provider, shortModelName(call.model), call.reasoningLevel],
  }));
  return {
    callsById,
    currentPhaseIndex:
      run.currentPhase === null
        ? undefined
        : phaseIndexByTitle.get(run.currentPhase),
    progress: { phases, agents },
  };
}

function activateWorkflowAgent(
  agent: WorkflowProgressAgent,
  callsById: ReadonlyMap<string, WorkflowCallView>,
  toThread: (threadId: string) => void,
): void {
  const childThreadId =
    agent.id === undefined
      ? null
      : (callsById.get(agent.id)?.childThreadId ?? null);
  if (childThreadId !== null) toThread(childThreadId);
}

function useWorkflowRun(threadId: string, runId: string | null) {
  const query = experimental_useRpcQuery({
    contract: workflowUiRpcContract,
    method: "workflowRunView",
    input: { threadId, runId },
  });
  const state: RunLoadState =
    query.data === undefined ||
    (query.error !== null && query.data.run === null)
      ? query.error === null
        ? { status: "loading" }
        : { status: "error", message: query.error.message }
      : {
          status: "ready",
          run: query.data.run,
          refreshError: query.error?.message ?? null,
        };
  return { state, refresh: query.refetch, refreshing: query.isFetching };
}

function useActiveWorkflowRuns(threadId: string) {
  return experimental_useRpcQuery({
    contract: workflowUiRpcContract,
    method: "workflowActiveRuns",
    input: { threadId },
  });
}

export function EmptyOrError({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="text-sm text-muted-foreground [overflow-wrap:anywhere]"
    >
      {children}
    </div>
  );
}

export function LoadingPreview() {
  return (
    <div
      className="space-y-2 motion-reduce:[&_.animate-pulse]:animate-none"
      aria-busy="true"
    >
      <Skeleton className="h-3.5 w-44 max-w-full rounded-sm" />
      <Skeleton className="h-3 w-2/3 rounded-sm" />
      <Skeleton className="h-3 w-1/2 rounded-sm" />
    </div>
  );
}

export function WorkflowRunPanelState({ children }: { children: ReactNode }) {
  return (
    <div className="max-h-full overflow-auto overscroll-contain p-4">
      {children}
    </div>
  );
}

function WorkflowReadError({
  message,
  refresh,
  refreshing,
  stale = false,
}: {
  message: string;
  refresh: () => Promise<void>;
  refreshing: boolean;
  stale?: boolean;
}) {
  const ru = useRussian();
  return (
    <div
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-2 text-xs",
        stale
          ? "bg-warning/5 px-2.5 py-1.5 text-warning-text"
          : "text-destructive-text",
      )}
    >
      <div
        role={stale ? "status" : "alert"}
        className="flex min-w-0 flex-auto items-start gap-1.5 [overflow-wrap:anywhere]"
      >
        <Icon
          name={stale ? "AlertCircle" : "CircleX"}
          className="mt-px size-3.5 shrink-0"
          aria-hidden
        />
        <span>
          {stale
            ? ru
              ? `Не удалось обновить данные. ${message}`
              : `Could not refresh: ${message}`
            : message}
        </span>
      </div>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="text-foreground"
        disabled={refreshing}
        onClick={() => void refresh()}
      >
        {ru ? "Повторить" : "Retry"}
      </Button>
    </div>
  );
}

function WorkflowStatusBanner() {
  const { scope } = useComposer();
  if (scope.kind !== "thread") return null;
  return (
    <WorkflowStatusBannerLoaded
      key={scope.threadId}
      threadId={scope.threadId}
    />
  );
}

function WorkflowComposerSummary({ run }: { run: WorkflowRunView }) {
  const ru = useRussian();
  const shared = buildSharedWorkflowView(run, ru);
  return (
    <>
      <Icon
        name="Workflow"
        className={activityIconClass("active", "size-3.5 shrink-0")}
        aria-hidden
      />
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-start">
        <span
          className="min-w-0 font-medium text-foreground [overflow-wrap:anywhere]"
          title={run.name}
        >
          {run.name}
        </span>
        {shared.progress.agents.length === 0 ? null : (
          <span className="min-w-0 text-2xs tabular-nums text-subtle-foreground [overflow-wrap:anywhere]">
            {agentCountLabel(shared.progress.agents, ru)}
          </span>
        )}
        {run.startedAt === null ? null : (
          <span className="min-w-0 text-2xs tabular-nums text-subtle-foreground [overflow-wrap:anywhere]">
            <WorkflowDuration startedAt={run.startedAt} />
          </span>
        )}
      </span>
      <WorkflowPhaseStrip
        progress={shared.progress}
        currentPhaseIndex={shared.currentPhaseIndex}
        settled={false}
        className="w-16 max-w-1/4 shrink-0 motion-reduce:[&_.animate-pulse]:animate-none"
      />
    </>
  );
}

function WorkflowComposerCard({ run }: { run: WorkflowRunView }) {
  const ru = useRussian();
  const navigate = usePultNavigate();
  const panel = experimental_useAppPanel();
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();
  const toggleId = useId();
  const shared = buildSharedWorkflowView(run, ru);
  const focus = useDisclosureFocusHandoff(expanded, () =>
    setExpanded((value) => !value),
  );

  return (
    <section
      aria-label={ru ? "Процесс" : "Workflow"}
      className="overflow-hidden rounded-lg border border-border bg-surface-raised-solid"
      style={{ minHeight: WORKFLOW_CARD_ROW_HEIGHT }}
    >
      <div
        role="group"
        aria-label={
          ru
            ? `Управление процессом «${run.name}»`
            : `Workflow controls: ${run.name}`
        }
        className="flex w-full items-stretch"
      >
        <button
          ref={focus.triggerRef}
          type="button"
          id={toggleId}
          aria-expanded={expanded}
          aria-controls={bodyId}
          aria-label={ru ? `Процесс «${run.name}»` : `Workflow: ${run.name}`}
          onClick={focus.onTriggerClick}
          className={cn(
            WORKFLOW_HEADER_BUTTON_CLASS,
            PROMPT_STACK_DISCLOSURE_TRIGGER_CLASS,
          )}
        >
          <WorkflowComposerSummary run={run} />
          <PromptStackChevron isExpanded={expanded} />
        </button>
        <button
          type="button"
          aria-label={
            ru
              ? `Открыть процесс «${run.name}» в боковой панели`
              : `Open workflow ${run.name} in side panel`
          }
          onClick={() =>
            panel.openTab({
              tab: {
                id: WORKFLOW_PANEL_ACTION_ID,
                context: { kind: "thread" },
                availability: "action",
              },
              title: run.name,
              params: { runId: run.id },
            })
          }
          className={WORKFLOW_OPEN_BUTTON_CLASS}
        >
          <Icon name="ArrowRight" className="size-3.5" aria-hidden />
        </button>
      </div>
      <section
        id={bodyId}
        role="region"
        aria-labelledby={toggleId}
        aria-hidden={!expanded}
        inert={!expanded}
        className={cn(
          "grid overflow-hidden transition-[grid-template-rows,opacity,border-color] duration-200 ease-out motion-reduce:transition-none",
          expanded
            ? "grid-rows-[1fr] border-t border-border opacity-100"
            : "pointer-events-none grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="overflow-hidden bg-popover">
          <WorkflowDetailScroll
            progress={shared.progress}
            currentPhaseIndex={shared.currentPhaseIndex}
            settled={false}
            collapsiblePhases
          />
          <div className="px-1 pb-1">
            <PromptStackCollapseRow
              buttonRef={focus.collapseRef}
              controlsId={bodyId}
              label={
                ru
                  ? `Свернуть процесс «${run.name}»`
                  : `Collapse workflow ${run.name}`
              }
              onCollapse={focus.onCollapseClick}
            />
          </div>
        </div>
      </section>
    </section>
  );
}

function WorkflowStackFront({
  runs,
  onExpand,
  buttonRef,
}: {
  runs: readonly WorkflowRunView[];
  onExpand: () => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
}) {
  const ru = useRussian();
  const front = runs[0]!;
  return (
    <PromptStackPeekLayers hiddenCount={runs.length - 1}>
      <section
        aria-label={ru ? "Процессы" : "Workflows"}
        className="overflow-hidden rounded-lg border border-border bg-surface-raised-solid"
        style={{ minHeight: WORKFLOW_CARD_ROW_HEIGHT }}
      >
        <button
          ref={buttonRef}
          type="button"
          aria-expanded={false}
          aria-label={
            ru
              ? `Активные процессы (${runs.length}). Показать все`
              : `${runs.length} workflows running. Show all`
          }
          onClick={onExpand}
          className={cn(
            WORKFLOW_HEADER_BUTTON_CLASS,
            PROMPT_STACK_DISCLOSURE_TRIGGER_CLASS,
            "w-full",
          )}
        >
          <WorkflowComposerSummary run={front} />
          <PromptStackCountSlot count={runs.length} />
        </button>
      </section>
    </PromptStackPeekLayers>
  );
}

function WorkflowStatusBannerLoaded({ threadId }: { threadId: string }) {
  const ru = useRussian();
  const query = useActiveWorkflowRuns(threadId);
  const runs = query.data?.runs ?? [];
  const [stackExpanded, setStackExpanded] = useState(false);
  const listId = useId();
  const focus = useDisclosureFocusHandoff(stackExpanded, () =>
    setStackExpanded((value) => !value),
  );

  if (stackExpanded && runs.length < 2) {
    setStackExpanded(false);
  }
  if (runs.length === 0) return null;

  const collapsed = runs.length > 1 && !stackExpanded;
  return (
    <section
      aria-label={ru ? "Активные процессы" : "Active workflows"}
      className="flex flex-col gap-2"
    >
      {query.error !== null && (
        <WorkflowReadError
          message={query.error.message}
          refresh={query.refetch}
          refreshing={query.isFetching}
          stale
        />
      )}
      {collapsed ? (
        <WorkflowStackFront
          runs={runs}
          buttonRef={focus.triggerRef}
          onExpand={focus.onTriggerClick}
        />
      ) : null}
      <div hidden={collapsed} className="flex flex-col gap-1">
        <div id={listId} className="flex flex-col gap-2">
          {runs.map((run) => (
            <WorkflowComposerCard key={run.id} run={run} />
          ))}
        </div>
        {runs.length > 1 && stackExpanded ? (
          <PromptStackCollapseRow
            buttonRef={focus.collapseRef}
            controlsId={listId}
            label={
              ru
                ? `Свернуть процессы (${runs.length})`
                : `Collapse ${runs.length} workflows`
            }
            onCollapse={focus.onCollapseClick}
          />
        ) : null}
      </div>
    </section>
  );
}

function WorkflowPreviewDirective({
  attributes,
  source,
  message,
}: PluginMessageDirectiveProps) {
  const ru = useRussian();
  const runId = directiveRunId(attributes);
  if (runId === null) {
    return (
      <EmptyOrError>
        {ru
          ? "Для workflow-preview укажи один атрибут run с идентификатором запуска. Например,"
          : "workflow-preview requires exactly one valid run attribute, e.g."}{" "}
        <code>::workflow-preview{'{run="wfr_…"}'}</code>
      </EmptyOrError>
    );
  }
  return (
    <WorkflowPreviewLoaded
      runId={runId}
      threadId={message.threadId}
      source={source}
    />
  );
}

function WorkflowPreviewLoaded({
  runId,
  threadId,
  source,
}: {
  runId: string;
  threadId: string;
  source: string;
}) {
  const ru = useRussian();
  const navigate = usePultNavigate();
  const panel = experimental_useAppPanel();
  const { state, refresh, refreshing } = useWorkflowRun(threadId, runId);
  const [expanded, setExpanded] = useState(true);
  const bodyId = useId();
  const toggleId = useId();
  if (state.status === "loading") return <LoadingPreview />;
  if (state.status === "error") {
    return (
      <WorkflowReadError
        message={state.message}
        refresh={refresh}
        refreshing={refreshing}
      />
    );
  }
  if (state.run === null) {
    return (
      <EmptyOrError>
        {ru ? "Запуск процесса не найден." : "Workflow run not found."}
      </EmptyOrError>
    );
  }
  const run = state.run;
  const shared = buildSharedWorkflowView(run, ru);
  const activityState = runActivityState(run);
  return (
    <section
      className="my-2 overflow-hidden rounded-lg border border-border bg-surface-recessed"
      title={source}
      aria-label={ru ? "Процесс" : "Workflow"}
    >
      <button
        type="button"
        id={toggleId}
        aria-expanded={expanded}
        aria-controls={bodyId}
        aria-label={ru ? `Процесс «${run.name}»` : `Workflow: ${run.name}`}
        onClick={() => setExpanded((value) => !value)}
        className={activityRowClass(
          activityState,
          "flex min-h-8 w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-none px-3 py-1.5 text-xs text-foreground shadow-none ring-0 transition-colors hover:bg-background/80 focus-visible:-outline-offset-2",
        )}
      >
        <Icon
          name="Workflow"
          className={activityIconClass(activityState, "size-3.5 shrink-0")}
          aria-hidden
        />
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-start">
          <span
            className={activityTextClass(
              activityState,
              "min-w-0 no-underline [overflow-wrap:anywhere]",
            )}
            title={run.name}
          >
            {run.name}
          </span>
          {shared.progress.agents.length > 0 ? (
            <span
              className={activityMetaClass(
                activityState,
                "min-w-0 text-2xs tabular-nums [overflow-wrap:anywhere]",
              )}
            >
              {agentCountLabel(shared.progress.agents, ru)}
            </span>
          ) : null}
          {run.startedAt === null ? null : (
            <span
              className={activityMetaClass(
                activityState,
                "min-w-0 text-2xs tabular-nums [overflow-wrap:anywhere]",
              )}
            >
              <RunDuration
                startedAt={run.startedAt}
                finishedAt={run.finishedAt}
              />
            </span>
          )}
        </span>
        <WorkflowRunStatus status={run.status} />
        <Icon
          name="ChevronDown"
          className={cn(
            activityIconClass(activityState),
            "size-3.5 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
            expanded && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      <WorkflowPhaseStrip
        progress={shared.progress}
        currentPhaseIndex={shared.currentPhaseIndex}
        settled={!isRunActive(run)}
        className="px-3 pb-2 motion-reduce:[&_.animate-pulse]:animate-none"
      />
      <section
        id={bodyId}
        role="region"
        aria-labelledby={toggleId}
        aria-hidden={!expanded}
        inert={!expanded}
        className={cn(
          "grid overflow-hidden transition-[grid-template-rows,opacity,border-color] duration-200 ease-out motion-reduce:transition-none",
          expanded
            ? "grid-rows-[1fr] border-t border-border opacity-100"
            : "pointer-events-none grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="overflow-hidden bg-popover">
          <WorkflowDetailScroll
            progress={shared.progress}
            settled={!isRunActive(run)}
            error={run.error}
            collapsiblePhases
            currentPhaseIndex={shared.currentPhaseIndex}
            terminalState={runTerminalState(run)}
            onAgentActivate={(agent) =>
              activateWorkflowAgent(agent, shared.callsById, (threadId) =>
                navigate.toThread(threadId),
              )
            }
          />
        </div>
      </section>
      {state.refreshError === null ? null : (
        <div className="border-t border-border-seam bg-popover px-3 py-2">
          <WorkflowReadError
            message={state.refreshError}
            refresh={refresh}
            refreshing={refreshing}
            stale
          />
        </div>
      )}
      <div className="flex min-h-9 items-center border-t border-border-seam bg-popover px-2">
        <span className="flex-1" />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-auto min-h-7 min-w-0 whitespace-normal px-2 text-xs"
          onClick={() =>
            panel.openTab({
              tab: {
                id: WORKFLOW_PANEL_ACTION_ID,
                context: { kind: "thread" },
                availability: "action",
              },
              title: run.name,
              params: { runId: run.id },
            })
          }
        >
          {ru ? "Открыть в правой панели" : "Open in right panel"}
          <Icon name="ArrowRight" className="size-3" aria-hidden />
        </Button>
      </div>
    </section>
  );
}

function WorkflowRunPanel({
  threadId,
  params,
}: ExperimentalThreadActionTabProps) {
  const ru = useRussian();
  const runId = panelRunId(params);
  return (
    <div className="h-full min-h-0 flex-1 bg-background">
      {runId === undefined ? (
        <WorkflowRunPanelState>
          <EmptyOrError>
            {ru
              ? "Неверные параметры запуска. Открой процесс из треда."
              : "This workflow panel has invalid run parameters. Open the workflow from the thread."}
          </EmptyOrError>
        </WorkflowRunPanelState>
      ) : (
        <WorkflowRunPanelLoaded threadId={threadId} runId={runId} />
      )}
    </div>
  );
}

function WorkflowRunPanelLoaded({
  threadId,
  runId,
}: {
  threadId: string;
  runId: string | null;
}) {
  const ru = useRussian();
  const navigate = usePultNavigate();
  const stopRun = experimental_useRpcMutation({
    contract: workflowUiRpcContract,
    method: "workflowStopRun",
  });
  const { state, refresh, refreshing } = useWorkflowRun(threadId, runId);
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState<string | null>(null);
  const run = state.status === "ready" ? state.run : null;
  const shared = useMemo(
    () => (run === null ? null : buildSharedWorkflowView(run, ru)),
    [run, ru],
  );
  if (state.status === "loading") {
    return (
      <WorkflowRunPanelState>
        <LoadingPreview />
      </WorkflowRunPanelState>
    );
  }
  if (state.status === "error") {
    return (
      <WorkflowRunPanelState>
        <WorkflowReadError
          message={state.message}
          refresh={refresh}
          refreshing={refreshing}
        />
      </WorkflowRunPanelState>
    );
  }
  if (run === null || shared === null) {
    return (
      <WorkflowRunPanelState>
        <EmptyOrError>
          {ru
            ? "В этом треде нет запусков процесса."
            : "No workflow runs were found for this thread."}
        </EmptyOrError>
      </WorkflowRunPanelState>
    );
  }
  const completedCalls = shared.progress.agents.filter(
    (agent) => agent.state === "done",
  ).length;
  const cachedCalls = shared.progress.agents.filter(
    (agent) => agent.cached,
  ).length;
  const stop = async () => {
    setStopping(true);
    setStopError(null);
    try {
      await stopRun.mutate({ threadId, runId: run.id });
      await refresh();
    } catch (error) {
      setStopError(error instanceof Error ? error.message : String(error));
    } finally {
      setStopping(false);
    }
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        data-detail-scroll-area="workflow-panel"
        role="region"
        aria-label={run.name}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 focus-visible:-outline-offset-2"
      >
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">
              {run.name}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
              {run.description}
            </p>
          </div>
          <WorkflowRunStatus status={run.status} />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-2xs tabular-nums text-subtle-foreground">
          <span>
            {shared.progress.agents.length > 0
              ? `${agentCountLabel(shared.progress.agents, ru)} · `
              : ""}
            {run.startedAt === null ? (
              ru ? (
                "Не запущен"
              ) : (
                "Not started"
              )
            ) : (
              <>
                <RunDuration
                  startedAt={run.startedAt}
                  finishedAt={run.finishedAt}
                />{" "}
                {isRunActive(run)
                  ? ru
                    ? "прошло"
                    : "elapsed"
                  : ru
                    ? "всего"
                    : "total"}
              </>
            )}
          </span>
          <span className="ml-auto font-mono">{run.id.slice(-8)}</span>
        </div>
        <WorkflowPhaseStrip
          progress={shared.progress}
          currentPhaseIndex={shared.currentPhaseIndex}
          settled={!isRunActive(run)}
          className="mt-3 motion-reduce:[&_.animate-pulse]:animate-none"
        />
        {stopError === null || !isRunActive(run) ? null : (
          <div
            role="alert"
            className="mt-3 flex items-start gap-1.5 bg-destructive/5 px-3 py-2 text-xs text-destructive-text [overflow-wrap:anywhere]"
          >
            <Icon
              name="CircleX"
              className="mt-px size-3.5 shrink-0"
              aria-hidden
            />
            <span>
              {ru
                ? `Не удалось остановить процесс. ${stopError}`
                : `Could not stop workflow: ${stopError}`}
            </span>
          </div>
        )}
        {state.refreshError === null ? null : (
          <div className="mt-3">
            <WorkflowReadError
              message={state.refreshError}
              refresh={refresh}
              refreshing={refreshing}
              stale
            />
          </div>
        )}
        <div className="my-4 h-px bg-border-seam" />
        <h3 className="mb-2 text-xs font-medium text-muted-foreground">
          {ru ? "Этапы" : "Phases"}
        </h3>
        <div className={cn("-mx-2", WORKFLOW_STEPS_CLASS)}>
          <WorkflowProgress
            progress={shared.progress}
            settled={!isRunActive(run)}
            error={run.error}
            collapsiblePhases
            currentPhaseIndex={shared.currentPhaseIndex}
            terminalState={runTerminalState(run)}
            onAgentActivate={(agent) =>
              activateWorkflowAgent(agent, shared.callsById, (threadId) =>
                navigate.toThread(threadId),
              )
            }
          />
        </div>
        <div className="my-4 h-px bg-border-seam" />
        <h3 className="mb-2 text-xs font-medium text-muted-foreground">
          {ru ? "Сведения о запуске" : "Run details"}
        </h3>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-xs tabular-nums [overflow-wrap:anywhere]">
          <dt className="text-subtle-foreground">
            {ru ? "Вызовы агентов" : "Agent calls"}
          </dt>
          <dd className="text-right text-muted-foreground">
            {completedCalls} {ru ? "из" : "of"} {shared.progress.agents.length}
          </dd>
          <dt className="text-subtle-foreground">
            {ru ? "Из кеша" : "Cache hits"}
          </dt>
          <dd className="text-right text-muted-foreground">{cachedCalls}</dd>
          <dt className="text-subtle-foreground">
            {ru ? "Начало" : "Started"}
          </dt>
          <dd className="text-right text-muted-foreground">
            {run.startedAt === null
              ? "—"
              : new Date(run.startedAt).toLocaleTimeString(ru ? "ru" : "en")}
          </dd>
          <dt className="text-subtle-foreground">
            {ru ? "Результат" : "Result"}
          </dt>
          <dd className="text-right text-muted-foreground">
            {run.resultAvailable ? (ru ? "Доступен" : "Available") : "—"}
          </dd>
        </dl>
      </div>
      {isRunActive(run) ? (
        <div className="border-t border-border-seam p-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-auto min-h-8 w-full whitespace-normal text-destructive-text"
            disabled={stopping}
            onClick={() => void stop()}
          >
            {stopping
              ? ru
                ? "Останавливаем…"
                : "Stopping…"
              : ru
                ? "Остановить процесс"
                : "Stop workflow"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export default definePluginApp((app) => {
  app.composer.customize({
    id: "workflow-status",
    scopes: ["thread"],
    banners: [
      { id: "active-runs", chrome: "bare", component: WorkflowStatusBanner },
    ],
  });
  app.slots.messageDirective({
    id: "workflow-preview",
    component: WorkflowPreviewDirective,
  });
  app.slots.experimental_tab({
    context: { kind: "thread" },
    availability: "action",
    id: WORKFLOW_PANEL_ACTION_ID,
    title: "Workflow run",
    icon: "Workflow",
    component: WorkflowRunPanel,
    layout: "flush",
  });
});
