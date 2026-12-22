import { ThreadQuestionFormHost } from "../user-questions/ThreadQuestionFormHost";
import { useStickyFooterAvailableHeight } from "../user-questions/useStickyFooterAvailableHeight";
import {
  Activity,
  createContext,
  Fragment,
  useContext,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import { TruncateStart } from "@pult/shared-ui/truncate-start";
import { fillTemplate, useTranslate } from "@/lib/i18n";
import type { RequestHeaderSubject } from "./approval-request-view";
import { ExpandableLine } from "@/components/ui/expandable-line.js";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";

export const InlinePendingInteractionContext = createContext<{
  promptShownAbove: string;
  close: () => void;
} | null>(null);

export const PendingInteractionStackContext = createContext<{
  position: number;
  total: number;
} | null>(null);

const ACCESSIBLE_SUBJECT_MAX_LENGTH = 200;
const FOOTER_CLASS =
  "flex flex-col gap-2 @md:flex-row @md:flex-wrap @md:items-center";

interface PendingInteractionShellProps {
  label: string;
  subject?: RequestHeaderSubject | null;
  title?: string;
  expandedByDefault: boolean;
  errorMessage?: string | null;
  footer?: ReactNode;
  children?: (isExpanded: boolean) => ReactNode;
  testId: string;
}

export function PendingInteractionShell({
  label,
  subject = null,
  title,
  expandedByDefault,
  errorMessage,
  footer,
  children,
  testId,
}: PendingInteractionShellProps) {
  const t = useTranslate();
  const inline = useContext(InlinePendingInteractionContext);
  const stack = useContext(PendingInteractionStackContext);
  const [isExpanded, setIsExpanded] = useState(expandedByDefault);
  const [previousExpandedByDefault, setPreviousExpandedByDefault] =
    useState(expandedByDefault);
  if (expandedByDefault !== previousExpandedByDefault) {
    setPreviousExpandedByDefault(expandedByDefault);
    if (expandedByDefault) setIsExpanded(true);
  }
  const rootRef = useRef<HTMLElement>(null);
  const availableHeight = useStickyFooterAvailableHeight(
    rootRef,
    inline !== null || (isExpanded && stack === null),
  );
  const fittedHeightStyle =
    availableHeight === null
      ? undefined
      : { maxHeight: Math.max(160, availableHeight) };
  const toggleRef = useRef<HTMLButtonElement>(null);
  const contentId = useId();
  const errorId = useId();
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (isNonImeKey(event, "Escape") && isExpanded && !event.defaultPrevented) {
      event.preventDefault();
      event.stopPropagation();
      setIsExpanded(false);
      toggleRef.current?.focus();
    }
  };
  const handleToggle = () => setIsExpanded((value) => !value);
  const requestName = [
    subject === null ? label : `${label}: ${accessibleSubject(subject)}`,
    ...(stack === null
      ? []
      : [
          fillTemplate(t("{position} of {total}"), {
            position: stack.position,
            total: stack.total,
          }),
        ]),
  ].join(", ");
  const toggleLabel = t(isExpanded ? "Hide details" : "Show details");
  const toggle = (
    <button
      ref={toggleRef}
      type="button"
      aria-controls={contentId}
      aria-expanded={isExpanded}
      aria-label={
        stack === null ? toggleLabel : `${toggleLabel}: ${requestName}`
      }
      onClick={handleToggle}
      className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      <Icon
        name="ChevronDown"
        className={cn(
          "size-3.5 transition-transform duration-200 motion-reduce:transition-none",
          isExpanded ? "rotate-180" : undefined,
        )}
      />
    </button>
  );
  const errorNode = errorMessage ? (
    <div
      id={errorId}
      aria-live="polite"
      className={
        inline || isExpanded
          ? cn(
              "rounded-md bg-surface-destructive px-2 py-1 text-xs text-destructive-text",
              inline ? "mt-1.5" : "mx-3 mb-3",
            )
          : "sr-only"
      }
    >
      {errorMessage}
    </div>
  ) : null;
  if (inline) {
    const inlineTitle = title === inline.promptShownAbove ? undefined : title;
    return (
      <section
        ref={rootRef}
        aria-label={requestName}
        data-testid={testId}
        data-presentation="inline"
        style={fittedHeightStyle}
        className="@container flex min-h-0 min-w-0 flex-col text-xs text-muted-foreground"
      >
        <ThreadQuestionFormHost
          density="compact"
          promptShownAbove={inline.promptShownAbove}
          closeInline={inline.close}
        >
          <div className="-m-1 max-h-[40dvh] min-h-0 touch-pan-y overflow-y-auto overscroll-contain p-1">
            {inlineTitle ? (
              <h3
                title={inlineTitle}
                className="min-w-0 truncate text-xs font-medium text-foreground"
              >
                {inlineTitle}
              </h3>
            ) : null}
            {children ? (
              <div className={inlineTitle ? "mt-1" : undefined}>
                {children(true)}
              </div>
            ) : null}
            {footer ? (
              <div className={cn("mt-1.5", FOOTER_CLASS)}>{footer}</div>
            ) : null}
          </div>
        </ThreadQuestionFormHost>
        {errorNode}
      </section>
    );
  }
  return (
    <section
      ref={rootRef}
      aria-label={requestName}
      data-testid={testId}
      data-expanded={isExpanded ? "" : undefined}
      onKeyDown={handleKeyDown}
      style={fittedHeightStyle}
      className="@container mb-2 flex min-h-0 min-w-0 max-w-full flex-col overflow-hidden rounded-lg border border-border bg-surface-recessed text-xs text-muted-foreground"
    >
      <div
        className={cn(
          "flex min-h-9 shrink-0 items-center gap-2 pl-3 pr-1.5",
          isExpanded ? "border-b border-border-hairline py-1.5" : "py-1",
        )}
      >
        <button
          type="button"
          aria-controls={contentId}
          aria-expanded={isExpanded}
          aria-label={requestName}
          aria-describedby={errorMessage ? errorId : undefined}
          onClick={handleToggle}
          className="flex min-h-7 min-w-0 flex-1 items-center rounded-md text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <span className="flex min-w-0 flex-1 items-start gap-2">
            <span className="flex h-[1lh] shrink-0 items-center text-xs">
              <AttentionDot hasError={Boolean(errorMessage)} />
            </span>
            <span
              title={label}
              className={cn(
                "text-xs font-medium text-foreground",
                isExpanded
                  ? "min-w-0 whitespace-normal"
                  : subject === null
                    ? "min-w-0 truncate"
                    : "shrink-0",
              )}
            >
              <BreakableLabel label={label} />
            </span>
            {!isExpanded && subject !== null ? (
              <CollapsedSubject subject={subject} />
            ) : null}
          </span>
        </button>
        {toggle}
      </div>
      <Activity mode={isExpanded ? "visible" : "hidden"}>
        <ThreadQuestionFormHost
          density="default"
          promptShownAbove={null}
          closeInline={null}
        >
          <div
            id={contentId}
            hidden={!isExpanded}
            className="min-h-0 max-h-[min(32rem,50dvh)] touch-pan-y overflow-y-auto overscroll-contain px-3 pb-3 pt-2.5"
          >
            {title ? (
              <h3 className="min-w-0 text-xs font-medium text-foreground">
                <ExpandableLine
                  fullText={title}
                  collapsedClassName="line-clamp-2"
                >
                  {title}
                </ExpandableLine>
              </h3>
            ) : null}
            {children ? (
              <div className={title ? "mt-2" : undefined}>
                {children(isExpanded)}
              </div>
            ) : null}
            {footer ? (
              <div className={cn("mt-3", FOOTER_CLASS)}>{footer}</div>
            ) : null}
          </div>
        </ThreadQuestionFormHost>
      </Activity>
      {errorNode}
    </section>
  );
}

function accessibleSubject(subject: RequestHeaderSubject): string {
  const text = subject.fullText.replace(/\s+/gu, " ").trim();
  return text.length <= ACCESSIBLE_SUBJECT_MAX_LENGTH
    ? text
    : `${text.slice(0, ACCESSIBLE_SUBJECT_MAX_LENGTH)}…`;
}

function CollapsedSubject({ subject }: { subject: RequestHeaderSubject }) {
  return (
    <span
      data-testid="request-subject"
      title={subject.fullText}
      className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted-foreground"
    >
      {subject.format === "path" ? (
        <TruncateStart className="min-w-0 font-mono">
          {subject.text}
        </TruncateStart>
      ) : (
        <span
          className={cn(
            "min-w-0 truncate",
            subject.format === "code" && "font-mono",
          )}
        >
          {subject.text}
        </span>
      )}
      {subject.more === null ? null : (
        <span className="shrink-0">{subject.more}</span>
      )}
    </span>
  );
}

function BreakableLabel({ label }: { label: string }) {
  return label.split(/([/\\])/).map((part, index) => (
    <Fragment key={index}>
      {part}
      {part === "/" || part === "\\" ? <wbr /> : null}
    </Fragment>
  ));
}

function AttentionDot({ hasError }: { hasError: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-2 shrink-0 rounded-full",
        hasError ? "bg-destructive-text" : "bg-attention",
      )}
    />
  );
}
