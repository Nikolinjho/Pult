import {
  InlinePendingInteractionContext,
  PendingInteractionShell,
  PendingInteractionStackContext,
} from "./PendingInteractionShell";
import { useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { PROMPT_STACK_TRACK_CLASS } from "@/components/promptbox/banner/PromptStackCard";
import { useStickyFooterAvailableHeight } from "@/components/thread/user-questions/useStickyFooterAvailableHeight";
import {
  assertNever,
  buildPendingInteractionApprovalResolution,
  describePendingInteractionToolUse,
  formatApprovalDecisionLabel,
  type PendingInteractionToolUseAsk,
} from "@pult/core-ui";
import { toFileChangeWithStats } from "@pult/client-core";
import { formatShellCommandForDisplay } from "@pult/thread-view";
import {
  isPluginPendingInteraction,
  type ApprovalPendingInteractionPayload,
  type InterfaceLanguage,
  type PendingInteraction,
  type PendingInteractionApprovalDecision,
  type PendingInteractionResolution,
  type PendingInteractionUserQuestionQuestion,
  type ThreadEventFileChange,
} from "@pult/domain";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { MarkdownPreview } from "@/components/ui/markdown-preview.js";
import { getDetailScrollMaxHeightClass } from "@/components/ui/detail-scroll-size.js";
import { UserQuestionAnswerForm } from "@/components/thread/user-questions/UserQuestionInteractionContent.js";
import { useResolveThreadPendingInteraction } from "@/hooks/mutations/thread-interaction-mutations";
import { PluginPendingInteractionComposer } from "@/components/plugin/PluginPendingInteractionComposer";
import {
  classifyInteractionRequest,
  type InteractionRequestView,
} from "./interaction-request";
import {
  describeApprovalRequestHeader,
  describeCommandGroups,
  describeFileChangeGroups,
  describePermissionGroups,
  pathHeaderSubject,
  requestedCommand,
  requestedFileChanges,
  textHeaderSubject,
  type ApprovalDetailGroup,
  type ApprovalRequestSubject,
} from "./approval-request-view";
import { ApprovalDetailGroups } from "./ApprovalDetailGroups";
import { LazyApprovalFileChanges } from "./LazyApprovalFileChanges";
import { pluralLabel, useLanguage } from "@/lib/i18n";
import { getMutationErrorMessage } from "@/lib/mutation-errors";
import {
  presentationIconName,
  presentationTintStyle,
} from "@/components/thread/timeline/presentation-display";
import { PluginCompactIconMask } from "@/components/plugin/PluginIcon";
import { usePluginIconUrl } from "@/lib/plugin-logos";
import { cn } from "@pult/shared-ui/lib/utils";
import { localizeTitleLabel } from "@/components/thread/timeline/timeline-title-language";

interface ThreadPendingInteractionBannersProps {
  interactions: readonly PendingInteraction[];
  threadId: string;
}

interface PendingInteractionBannerProps {
  interaction: PendingInteraction;
  threadId: string;
  collapsedByDefault: boolean;
}

interface ApprovalPendingInteractionBannerProps {
  interaction: PendingInteraction;
  payload: ApprovalPendingInteractionPayload;
  subject: ApprovalRequestSubject;
  threadId: string;
  collapsedByDefault: boolean;
}

interface UserQuestionPendingInteractionBannerProps {
  interaction: PendingInteraction;
  questions: readonly PendingInteractionUserQuestionQuestion[];
  threadId: string;
  collapsedByDefault: boolean;
}

interface ApprovalSubject {
  title: string;
  body: ReactNode;
}

const COMMAND_PREVIEW_LINE_COUNT = 4;
const APPROVAL_DECISION_ORDER: Record<
  PendingInteractionApprovalDecision,
  number
> = { deny: 0, allow_for_session: 1, allow_once: 2 };

interface BuildApprovalSubjectInput {
  language: InterfaceLanguage;
  fileChanges: readonly ThreadEventFileChange[];
  payload: ApprovalPendingInteractionPayload;
  subject: ApprovalRequestSubject;
}

interface UseApprovalDecisionSubmissionArgs {
  fallbackMessage: string;
  interaction: PendingInteraction;
  threadId: string;
}

interface ApprovalDecisionSubmission {
  errorMessage: string | null;
  loadingDecision: PendingInteractionApprovalDecision | null;
  submitDecision: (decision: PendingInteractionApprovalDecision) => void;
  submitDisabled: boolean;
}

export function ThreadPendingInteractionBanners({
  interactions,
  threadId,
}: ThreadPendingInteractionBannersProps) {
  const isInline = useContext(InlinePendingInteractionContext) !== null;
  const isStacked = !isInline && interactions.length > 1;
  const stackRef = useRef<HTMLDivElement>(null);
  const availableHeight = useStickyFooterAvailableHeight(stackRef, isStacked);
  const banners = interactions.map((interaction, index) => (
    <PendingInteractionStackContext.Provider
      key={interaction.id}
      value={
        isStacked ? { position: index + 1, total: interactions.length } : null
      }
    >
      <PendingInteractionBanner
        interaction={interaction}
        threadId={threadId}
        collapsedByDefault={index > 0}
      />
    </PendingInteractionStackContext.Provider>
  ));
  if (isInline) return banners;
  return (
    <div
      ref={stackRef}
      data-testid="pending-interaction-stack"
      data-scrolling={isStacked ? "" : undefined}
      style={
        isStacked && availableHeight !== null
          ? { maxHeight: `min(${Math.max(160, availableHeight)}px, 60dvh)` }
          : undefined
      }
      className={
        isStacked
          ? "max-h-[60dvh] min-w-0 touch-pan-y overflow-y-auto overscroll-contain"
          : "min-w-0"
      }
    >
      <div className={cn("grid gap-2", PROMPT_STACK_TRACK_CLASS)}>
        {banners}
      </div>
    </div>
  );
}

function PendingInteractionBanner({
  interaction,
  threadId,
  collapsedByDefault,
}: PendingInteractionBannerProps) {
  const request = classifyInteractionRequest(interaction);
  if (request.family === "approval") {
    return (
      <ApprovalPendingInteractionBanner
        interaction={interaction}
        payload={request.payload}
        subject={request.subject}
        threadId={threadId}
        collapsedByDefault={collapsedByDefault}
      />
    );
  }
  switch (request.kind) {
    case "user_question":
      return (
        <ThreadUserQuestionPendingInteractionBanner
          interaction={interaction}
          questions={request.questions}
          threadId={threadId}
          collapsedByDefault={collapsedByDefault}
        />
      );
    case "plan_review":
      return (
        <PlanReviewRequestBanner
          interaction={interaction}
          request={request}
          threadId={threadId}
          collapsedByDefault={collapsedByDefault}
        />
      );
    default:
      return (
        <div
          data-testid="plugin-request-banner"
          data-request-kind={request.kind}
        >
          <PluginPendingInteractionComposer
            collapsedByDefault={collapsedByDefault}
            interaction={interaction}
            request={{
              pluginId: request.pluginId,
              rendererId: request.name,
              title: request.title,
              data: request.data,
            }}
            origin={
              isPluginPendingInteraction(interaction) ? "plugin" : "provider"
            }
          />
        </div>
      );
  }
}

interface PlanReviewRequestBannerProps {
  interaction: PendingInteraction;
  request: Extract<InteractionRequestView, { kind: "plan_review" }>;
  threadId: string;
  collapsedByDefault: boolean;
}

function useApprovalDecisionSubmission({
  fallbackMessage,
  interaction,
  threadId,
}: UseApprovalDecisionSubmissionArgs): ApprovalDecisionSubmission {
  const resolvePendingInteraction =
    useResolveThreadPendingInteraction(threadId);
  const isResolving = interaction.status === "resolving";
  const errorMessage = resolvePendingInteraction.error
    ? getMutationErrorMessage({
        error: resolvePendingInteraction.error,
        fallbackMessage,
        lifecycleOperation: "resolve_interaction",
        prefersFallbackToGenericHttpFailure: true,
      })
    : null;
  const submitDecision = (
    decision: PendingInteractionApprovalDecision,
  ): void => {
    const resolution = buildPendingInteractionApprovalResolution(
      interaction,
      decision,
    );
    void resolvePendingInteraction
      .mutateAsync({ threadId, interactionId: interaction.id, resolution })
      .catch(() => {});
  };
  return {
    errorMessage,
    loadingDecision: isResolving
      ? approvalResolutionDecision(interaction.resolution)
      : null,
    submitDecision,
    submitDisabled: resolvePendingInteraction.isPending || isResolving,
  };
}

function PlanReviewRequestBanner({
  interaction,
  request,
  threadId,
  collapsedByDefault,
}: PlanReviewRequestBannerProps) {
  const language = useLanguage();
  const ru = language === "ru";
  const { errorMessage, loadingDecision, submitDecision, submitDisabled } =
    useApprovalDecisionSubmission({
      fallbackMessage: ru
        ? "Не удалось отправить решение. Повтори попытку."
        : "Failed to submit your review. Try again.",
      interaction,
      threadId,
    });
  const { approval } = request;
  const { plan, planFilePath } = request.review;
  return (
    <PendingInteractionShell
      label={ru ? "Проверка плана" : "Plan review"}
      subject={pathHeaderSubject(
        planFilePath === null ? [] : [planFilePath],
        language,
      )}
      title={
        approval.reason ?? (ru ? "Перейти к реализации?" : "Ready to code?")
      }
      expandedByDefault={!collapsedByDefault}
      errorMessage={errorMessage}
      testId="plan-review-banner"
      footer={
        <ApprovalDecisionButtons
          approval={approval}
          disabled={submitDisabled}
          loadingDecision={loadingDecision}
          onDecide={submitDecision}
        />
      }
    >
      {() => (
        <div
          className="overflow-hidden rounded-md bg-card"
          data-testid="plan-review-request"
        >
          <div
            className={cn(
              getDetailScrollMaxHeightClass("base"),
              "overflow-auto overscroll-contain px-3 py-2",
            )}
          >
            <MarkdownPreview content={plan} className="text-xs" />
          </div>
          {planFilePath ? (
            <p className="break-all border-t border-border px-3 py-2 font-mono text-xs text-muted-foreground">
              {planFilePath}
            </p>
          ) : null}
        </div>
      )}
    </PendingInteractionShell>
  );
}

function ApprovalPendingInteractionBanner({
  interaction,
  payload,
  subject,
  threadId,
  collapsedByDefault,
}: ApprovalPendingInteractionBannerProps) {
  const language = useLanguage();
  const { errorMessage, loadingDecision, submitDecision, submitDisabled } =
    useApprovalDecisionSubmission({
      fallbackMessage:
        language === "ru"
          ? "Не удалось отправить решение. Повтори попытку."
          : "Failed to send your decision. Try again.",
      interaction,
      threadId,
    });
  const fileChanges = requestedFileChanges(interaction);
  const view = useMemo(
    () => buildApprovalSubject({ fileChanges, payload, subject, language }),
    [fileChanges, payload, subject, language],
  );
  const header = describeApprovalRequestHeader({
    fileChanges,
    language,
    payload,
    subject,
  });

  return (
    <PendingInteractionShell
      label={header.label}
      subject={header.subject}
      title={view.title}
      expandedByDefault={!collapsedByDefault}
      errorMessage={errorMessage}
      testId="approval-banner"
      footer={
        <ApprovalDecisionButtons
          approval={payload}
          disabled={submitDisabled}
          loadingDecision={loadingDecision}
          onDecide={submitDecision}
        />
      }
    >
      {() => view.body}
    </PendingInteractionShell>
  );
}

function ThreadUserQuestionPendingInteractionBanner({
  interaction,
  questions,
  threadId,
  collapsedByDefault,
}: UserQuestionPendingInteractionBannerProps) {
  const ru = useLanguage() === "ru";
  const isResolving = interaction.status === "resolving";

  return (
    <PendingInteractionShell
      label={
        ru
          ? questions.length === 1
            ? "Вопрос агента"
            : "Вопросы агента"
          : questions.length === 1
            ? "Question"
            : `${questions.length} questions`
      }
      subject={
        questions[0] === undefined
          ? null
          : textHeaderSubject(questions[0].prompt)
      }
      expandedByDefault={!collapsedByDefault}
      testId="user-question-banner"
    >
      {() => (
        <UserQuestionAnswerForm
          interactionId={interaction.id}
          isResolving={isResolving}
          questions={questions}
          threadId={threadId}
        />
      )}
    </PendingInteractionShell>
  );
}

interface ApprovalDecisionButtonsProps {
  approval: ApprovalPendingInteractionPayload;
  disabled: boolean;
  loadingDecision: PendingInteractionApprovalDecision | null;
  onDecide: (decision: PendingInteractionApprovalDecision) => void;
}

function ApprovalDecisionButtons({
  approval,
  disabled,
  loadingDecision,
  onDecide,
}: ApprovalDecisionButtonsProps) {
  const language = useLanguage();
  const denyFirst = [...approval.availableDecisions].sort(
    (left, right) =>
      APPROVAL_DECISION_ORDER[left] - APPROVAL_DECISION_ORDER[right],
  );
  return denyFirst.map((decision, index) => (
    <ApprovalDecisionButton
      key={decision}
      decision={decision}
      disabled={disabled}
      isLoading={loadingDecision === decision}
      onClick={() => onDecide(decision)}
      label={formatApprovalDecisionLabel(approval.subject, decision, language)}
      className={index === 0 && decision === "deny" ? "@md:mr-auto" : undefined}
    />
  ));
}

interface ApprovalDecisionButtonProps {
  className?: string;
  decision: PendingInteractionApprovalDecision;
  disabled: boolean;
  isLoading: boolean;
  onClick: () => void;
  label: string;
}

function ApprovalDecisionButton({
  className,
  decision,
  disabled,
  isLoading,
  onClick,
  label,
}: ApprovalDecisionButtonProps) {
  const spinner = isLoading ? (
    <Icon name="Spinner" className="size-3 motion-safe:animate-spin" />
  ) : null;
  return (
    <Button
      type="button"
      size="sm"
      variant={approvalDecisionButtonVariant(decision)}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "h-auto min-h-8 max-w-full whitespace-normal py-1",
        className,
      )}
    >
      {spinner}
      {label}
    </Button>
  );
}

function approvalDecisionButtonVariant(
  decision: PendingInteractionApprovalDecision,
): "default" | "outline" | "ghost" {
  switch (decision) {
    case "allow_once":
      return "default";
    case "allow_for_session":
      return "outline";
    case "deny":
      return "ghost";
  }
}

function approvalResolutionDecision(
  resolution: PendingInteractionResolution | null,
): PendingInteractionApprovalDecision | null {
  if (!resolution || "kind" in resolution) {
    return null;
  }
  return resolution.decision;
}

function ToolUseAskCard({ ask }: { ask: PendingInteractionToolUseAsk }) {
  const ru = useLanguage() === "ru";
  const iconUrl = usePluginIconUrl(ask.icon.glyph);
  return (
    <div
      className="min-w-0 max-w-full overflow-hidden rounded-md bg-card px-3 py-2"
      data-testid="tool-use-ask"
    >
      <div className="flex min-w-0 items-center gap-2 text-xs text-foreground">
        {iconUrl !== undefined ? (
          <PluginCompactIconMask
            url={iconUrl}
            className="size-3.5"
            style={presentationTintStyle(ask)}
          />
        ) : (
          <Icon
            name={presentationIconName(ask) ?? "Terminal"}
            fallback="Terminal"
            className="size-3.5 shrink-0"
            style={presentationTintStyle(ask)}
          />
        )}
        <span className="min-w-0 wrap-anywhere font-mono">
          {ask.headline ?? ask.tool}
        </span>
      </div>
      {ask.headline !== null ? (
        <p className="mt-1 wrap-anywhere text-xs text-muted-foreground">
          {ru ? `Инструмент: ${ask.tool}` : `Tool: ${ask.tool}`}
        </p>
      ) : null}
      {ask.detail !== null ? (
        <MarkdownPreview
          content={ask.detail}
          className="mt-1 text-xs text-muted-foreground"
          imagePolicy="alt-text"
        />
      ) : null}
    </div>
  );
}

function CommandPreview({
  command,
  cwd,
  groups,
}: {
  command: string;
  cwd: string | null;
  groups: readonly ApprovalDetailGroup[];
}) {
  const language = useLanguage();
  const ru = language === "ru";
  const [showsAllLines, setShowsAllLines] = useState(false);
  const displayCommand = formatShellCommandForDisplay(command);
  const lines = displayCommand.split("\n");
  const hiddenLineCount = Math.max(
    0,
    lines.length - COMMAND_PREVIEW_LINE_COUNT,
  );
  const visibleCommand =
    showsAllLines || hiddenLineCount === 0
      ? displayCommand
      : lines.slice(0, COMMAND_PREVIEW_LINE_COUNT).join("\n");
  return (
    <div
      className="min-w-0 max-w-full overflow-hidden rounded-md bg-card"
      data-testid="command-preview"
    >
      <pre
        className={cn(
          getDetailScrollMaxHeightClass("base"),
          "max-w-full overflow-auto overscroll-contain whitespace-pre-wrap wrap-anywhere px-3 py-2 font-mono text-xs leading-relaxed text-foreground",
        )}
      >
        $ {visibleCommand}
      </pre>
      {hiddenLineCount > 0 ? (
        <button
          type="button"
          aria-expanded={showsAllLines}
          onClick={() => setShowsAllLines((value) => !value)}
          className="block w-full border-t border-border px-3 py-1.5 text-left text-xs text-muted-foreground hover:bg-state-hover hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          {showsAllLines
            ? ru
              ? "Свернуть команду"
              : "Show less"
            : pluralLabel(language, hiddenLineCount, {
                en: ["Show {count} more line", "Show {count} more lines"],
                ru: [
                  "Показать ещё {count} строку",
                  "Показать ещё {count} строки",
                  "Показать ещё {count} строк",
                ],
              })}
        </button>
      ) : null}
      {cwd !== null || groups.length > 0 ? (
        <div className="grid gap-2 border-t border-border px-3 py-2 text-xs">
          {cwd === null ? null : (
            <p className="wrap-anywhere text-muted-foreground">{cwd}</p>
          )}
          {groups.length === 0 ? null : (
            <ApprovalDetailGroups groups={groups} />
          )}
        </div>
      ) : null}
    </div>
  );
}

function ApprovalDetailCard({
  groups,
}: {
  groups: readonly ApprovalDetailGroup[];
}) {
  return (
    <ApprovalDetailGroups
      groups={groups}
      className={cn(
        getDetailScrollMaxHeightClass("base"),
        "overflow-y-auto overscroll-contain rounded-md bg-card px-3 py-2",
      )}
    />
  );
}

function FileChangeDetails({
  fileChanges,
  groups,
}: {
  fileChanges: readonly ThreadEventFileChange[];
  groups: readonly ApprovalDetailGroup[];
}) {
  const changes = useMemo(
    () => fileChanges.map(toFileChangeWithStats),
    [fileChanges],
  );
  return (
    <div className="grid gap-2">
      {changes.length > 0 ? (
        <LazyApprovalFileChanges changes={changes} />
      ) : null}
      {groups.length > 0 ? <ApprovalDetailCard groups={groups} /> : null}
    </div>
  );
}

function buildApprovalSubject({
  fileChanges,
  language,
  payload,
  subject,
}: BuildApprovalSubjectInput): ApprovalSubject {
  const ru = language === "ru";
  switch (subject.kind) {
    case "command":
      return {
        title:
          payload.reason ??
          (ru ? "Выполнить эту команду?" : "Do you want to run this command?"),
        body: (
          <CommandPreview
            command={requestedCommand(subject)}
            cwd={subject.cwd}
            groups={describeCommandGroups(subject, language)}
          />
        ),
      };
    case "file_change": {
      const groups = describeFileChangeGroups(subject, fileChanges, language);
      return {
        title:
          payload.reason ??
          (ru ? "Внести эти изменения?" : "Do you want to make these changes?"),
        body:
          fileChanges.length > 0 || groups.length > 0 ? (
            <FileChangeDetails fileChanges={fileChanges} groups={groups} />
          ) : null,
      };
    }
    case "permission_grant": {
      const groups = [
        ...(subject.toolName === null
          ? []
          : [
              {
                id: "tool",
                label: ru ? "Инструмент" : "Tool",
                items: [subject.toolName],
                isMonospace: true,
              },
            ]),
        ...describePermissionGroups(subject.permissions, language, "request"),
      ];
      return {
        title:
          payload.reason ??
          (ru
            ? "Предоставить эти права?"
            : "Do you want to grant this permission?"),
        body: groups.length > 0 ? <ApprovalDetailCard groups={groups} /> : null,
      };
    }
    case "tool_use": {
      const ask = describePendingInteractionToolUse({ ...payload, subject });
      return {
        title:
          payload.reason ??
          localizeTitleLabel(ask.title, "presentation", language, {
            kind: "tool",
            name: subject.tool,
          }),
        body: <ToolUseAskCard ask={ask} />,
      };
    }
    default:
      return assertNever(subject);
  }
}
