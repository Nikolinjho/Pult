import { useId } from "react";
import { cn } from "@pult/shared-ui/lib/utils";
import type { TimelineWorkflowWorkRow } from "@pult/server-contract";
import {
  PROMPT_STACK_CARD_HEADER_BUTTON_CLASS,
  PROMPT_STACK_CARD_ROW_HEIGHT,
  PromptStackCard,
} from "@/components/promptbox/banner/PromptStackCard";
import {
  ThreadWorkflowCard,
  ThreadWorkflowSummary,
} from "@/components/promptbox/banner/ThreadWorkflowCard";
import {
  PROMPT_STACK_DISCLOSURE_TRIGGER_CLASS,
  PromptStackCollapseRow,
  PromptStackCountSlot,
  PromptStackPeekLayers,
  useDisclosureFocusHandoff,
} from "@pult/shared-ui/prompt-stack-disclosure";
import {
  fillTemplate,
  pluralLabel,
  useLanguage,
  useTranslate,
} from "@/lib/i18n";

interface ThreadWorkflowStackProps {
  workflows: readonly TimelineWorkflowWorkRow[];
  isStackExpanded: boolean;
  onToggleStack: () => void;
  expandedWorkflowIds: ReadonlySet<string>;
  onToggleWorkflow: (workflowId: string) => void;
}

export function ThreadWorkflowStack({
  workflows,
  isStackExpanded,
  onToggleStack,
  expandedWorkflowIds,
  onToggleWorkflow,
}: ThreadWorkflowStackProps) {
  const language = useLanguage();
  const t = useTranslate();
  const listId = useId();
  const { triggerRef, collapseRef, onTriggerClick, onCollapseClick } =
    useDisclosureFocusHandoff(isStackExpanded, onToggleStack);
  const running = workflows.filter((workflow) => workflow.status === "pending");
  const front = running[0];
  if (!front) {
    return null;
  }
  const stacked = running.length > 1;
  if (stacked && !isStackExpanded) {
    return (
      <PromptStackPeekLayers hiddenCount={running.length - 1}>
        <PromptStackCard
          ariaLabel="Workflows"
          className="overflow-hidden"
          style={{ minHeight: PROMPT_STACK_CARD_ROW_HEIGHT }}
        >
          <button
            ref={triggerRef}
            type="button"
            aria-expanded="false"
            aria-label={pluralLabel(language, running.length, {
              en: [
                "{count} workflows running. Show all",
                "{count} workflows running. Show all",
              ],
              ru: [
                "Работает {count} workflow. Показать все",
                "Работают {count} workflow. Показать все",
                "Работает {count} workflow. Показать все",
              ],
            })}
            onClick={onTriggerClick}
            className={cn(
              PROMPT_STACK_CARD_HEADER_BUTTON_CLASS,
              PROMPT_STACK_DISCLOSURE_TRIGGER_CLASS,
            )}
          >
            <ThreadWorkflowSummary workflow={front} />
            <PromptStackCountSlot count={running.length} />
          </button>
        </PromptStackCard>
      </PromptStackPeekLayers>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <div id={listId} className="flex flex-col gap-2">
        {running.map((workflow) => (
          <ThreadWorkflowCard
            key={workflow.id}
            workflow={workflow}
            isExpanded={expandedWorkflowIds.has(workflow.id)}
            onToggle={() => onToggleWorkflow(workflow.id)}
          />
        ))}
      </div>
      {stacked ? (
        <PromptStackCollapseRow
          buttonRef={collapseRef}
          controlsId={listId}
          label={fillTemplate(t("Collapse {count} workflows"), {
            count: running.length,
          })}
          onCollapse={onCollapseClick}
        />
      ) : null}
    </div>
  );
}
