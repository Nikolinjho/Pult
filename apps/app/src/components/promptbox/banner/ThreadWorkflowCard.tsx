import { useId } from "react";
import { isSettledWorkflowAgentState } from "@pult/domain";
import type { TimelineWorkflowWorkRow } from "@pult/server-contract";
import {
  PROMPT_STACK_CARD_HEADER_BUTTON_CLASS,
  PROMPT_STACK_CARD_ROW_HEIGHT,
  PromptStackCard,
} from "@/components/promptbox/banner/PromptStackCard";
import { LiveDurationText } from "@/components/thread/timeline/LiveDurationText";
import { WorkflowWorkRowBody } from "@/components/thread/timeline/WorkflowWorkRowBody";
import { activityIconClass } from "@pult/shared-ui/activity-row-styles";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  PROMPT_STACK_DISCLOSURE_TRIGGER_CLASS,
  PromptStackChevron,
  useDisclosureFocusHandoff,
  AnimatedDisclosureBody,
} from "@pult/shared-ui/prompt-stack-disclosure";
import { WorkflowPhaseStrip } from "@pult/shared-ui/workflow-progress";
import { fillTemplate, type Translate, useTranslate } from "@/lib/i18n";

function agentProgressLabel(
  workflow: TimelineWorkflowWorkRow,
  t: Translate,
): string | null {
  const agents = workflow.workflow?.agents ?? [];
  if (agents.length === 0) {
    return null;
  }
  const settled = agents.filter((agent) =>
    isSettledWorkflowAgentState(agent.state),
  ).length;
  return fillTemplate(t("{done}/{total} agents"), {
    done: settled,
    total: agents.length,
  });
}

interface ThreadWorkflowCardProps {
  workflow: TimelineWorkflowWorkRow;
  isExpanded: boolean;
  onToggle: () => void;
}

export function ThreadWorkflowSummary({
  workflow,
}: {
  workflow: TimelineWorkflowWorkRow;
}) {
  const t = useTranslate();
  const name = workflow.workflowName ?? workflow.description;
  const progress = agentProgressLabel(workflow, t);
  return (
    <>
      <Icon
        name="Workflow"
        className={activityIconClass("active", "size-3.5 shrink-0")}
        aria-hidden="true"
      />
      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
        <span
          className="min-w-0 truncate font-medium text-foreground"
          title={name}
        >
          {name}
        </span>
        {progress ? (
          <span className="shrink-0 text-2xs tabular-nums text-subtle-foreground">
            {progress}
          </span>
        ) : null}
        <span className="shrink-0 text-2xs tabular-nums text-subtle-foreground">
          <LiveDurationText startedAt={workflow.startedAt} />
        </span>
      </span>
      {workflow.workflow ? (
        <WorkflowPhaseStrip
          progress={workflow.workflow}
          settled={false}
          className="w-16 shrink-0"
        />
      ) : null}
    </>
  );
}

export function ThreadWorkflowCard({
  workflow,
  isExpanded,
  onToggle,
}: ThreadWorkflowCardProps) {
  const t = useTranslate();
  const bodyId = useId();
  const toggleId = useId();
  const { triggerRef, collapseRef, onTriggerClick, onCollapseClick } =
    useDisclosureFocusHandoff(isExpanded, onToggle);
  if (workflow.status !== "pending") {
    return null;
  }
  const name = workflow.workflowName ?? workflow.description;
  return (
    <PromptStackCard
      ariaLabel="Workflow"
      className="overflow-hidden"
      style={{ minHeight: PROMPT_STACK_CARD_ROW_HEIGHT }}
    >
      <button
        ref={triggerRef}
        type="button"
        id={toggleId}
        aria-expanded={isExpanded}
        aria-controls={bodyId}
        aria-label={`Workflow: ${name}`}
        onClick={onTriggerClick}
        className={cn(
          PROMPT_STACK_CARD_HEADER_BUTTON_CLASS,
          PROMPT_STACK_DISCLOSURE_TRIGGER_CLASS,
        )}
      >
        <ThreadWorkflowSummary workflow={workflow} />
        <PromptStackChevron isExpanded={isExpanded} />
      </button>
      <AnimatedDisclosureBody
        id={bodyId}
        labelledBy={toggleId}
        isExpanded={isExpanded}
        collapsedBorder="none"
        collapseLabel={fillTemplate(t("Collapse workflow {name}"), { name })}
        collapseRef={collapseRef}
        onCollapse={onCollapseClick}
      >
        <WorkflowWorkRowBody row={workflow} size="base" collapsiblePhases />
      </AnimatedDisclosureBody>
    </PromptStackCard>
  );
}
