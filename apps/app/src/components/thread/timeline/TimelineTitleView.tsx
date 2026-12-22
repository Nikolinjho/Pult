import {
  Fragment,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import type { InterfaceLanguage } from "@pult/domain";
import {
  assertNever,
  formatDiffStatsText,
  type TimelineTitle,
  type TimelineTitleAction,
  type TimelineTitleDecoration,
  type TimelineTitleSegment,
  type TimelineTitleSegmentAccent,
  type TimelineTitleTemplate,
  type TimelineTitleTone,
} from "@pult/thread-view";
import { cn } from "@pult/shared-ui/lib/utils";
import { Icon } from "@pult/shared-ui/icon";
import { DiffStatsTally } from "@pult/shared-ui/diff-stats-tally";
import { RouteAnchor } from "@/components/ui/app-route-anchor.js";
import { durationText } from "@/lib/duration-text";
import { translateRussian, useLanguage } from "@/lib/i18n";
import { LiveDurationText } from "./LiveDurationText.js";
import {
  interruptedCountLabel,
  titleStatusLabel,
  useLocalizedTimelineTitle,
} from "./timeline-title-language.js";
import {
  ThreadTitleMentions,
  useResolveThreadTitle,
  useThreadRoutePath,
} from "@/components/thread/ThreadTitleMentions";
import {
  ConversationMessageOverflowToggle,
  useIsOverflowing,
} from "./conversation-message-overflow.js";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";

export type TimelineTitleActionResolver = (
  action: TimelineTitleAction,
) => (() => void) | null;

interface TimelineTitleViewProps {
  title: TimelineTitle;
  onTitleAction?: TimelineTitleActionResolver;
  wrap?: boolean;
  showNativeTooltip?: boolean;
}

function emToneClass(tone: TimelineTitleTone): string {
  switch (tone) {
    case "default":
      return "font-medium text-foreground";
    case "summary":
      return "text-subtle-foreground";
    default:
      return assertNever(tone);
  }
}

function accentToneClass(
  accent: TimelineTitleSegmentAccent,
  em: boolean,
): string {
  switch (accent) {
    case "muted":
      return "text-muted-foreground";
    case "subtle":
      return "text-subtle-foreground";
    case "file":
      return em ? "font-medium text-timeline-accent" : "text-timeline-accent";
    default:
      return assertNever(accent);
  }
}

function plainToneClass(tone: TimelineTitleTone): string {
  switch (tone) {
    case "default":
      return "text-muted-foreground";
    case "summary":
      return "text-subtle-foreground";
    default:
      return assertNever(tone);
  }
}

function badgeToneClass(tone: "neutral" | "destructive"): string {
  return tone === "destructive"
    ? "text-destructive-text"
    : "text-muted-foreground";
}

const VERB_HIDDEN_IN_NARROW_CALLS: ReadonlySet<string> = new Set([
  "Ran {content}",
  "Ran tool {content}",
  "Read {path}",
] satisfies TimelineTitleTemplate[]);

function hidesVerbInNarrowCalls({ phrase }: TimelineTitle): boolean {
  return (
    phrase.kind === "template" &&
    VERB_HIDDEN_IN_NARROW_CALLS.has(phrase.template)
  );
}

const STATUS_ICONS = {
  error: "CircleX",
  interrupted: "AlertCircle",
  denied: "CircleX",
} as const;
const STATUS_DECORATION_TONE_CLASS = "text-subtle-foreground";
const STATUS_DECORATION_TEXT_CLASS = cn(
  "font-mono text-xs font-normal leading-none",
  STATUS_DECORATION_TONE_CLASS,
);

function renderStatusDecorationText(
  text: string,
  className?: string,
): ReactNode {
  return (
    <span className={cn(STATUS_DECORATION_TEXT_CLASS, "ml-px", className)}>
      {text}
    </span>
  );
}

function segmentContent(segment: TimelineTitleSegment): ReactNode {
  return segment.link?.kind === "thread" ? (
    <ThreadTitleMentions title={segment.text} />
  ) : (
    segment.text
  );
}

function renderSegment(
  segment: TimelineTitleSegment,
  index: number,
  tone: TimelineTitleTone,
  interactive: {
    onClick: (() => void) | null;
    linkHref: string | null;
  },
  wrap: boolean,
  className?: string,
): ReactNode {
  const widthClass = wrap
    ? "whitespace-pre-wrap"
    : segment.truncate
      ? "min-w-0 truncate whitespace-pre"
      : "shrink-0 whitespace-pre";
  const toneClass =
    segment.accent !== undefined
      ? accentToneClass(segment.accent, segment.em)
      : segment.em
        ? emToneClass(tone)
        : plainToneClass(tone);
  const baseClass = cn(
    widthClass,
    toneClass,
    segment.shimmer ? "animate-shine" : null,
    className,
  );

  if (interactive.linkHref !== null) {
    const href = interactive.linkHref;
    return (
      <RouteAnchor
        key={index}
        href={href}
        className={cn(
          baseClass,
          "cursor-pointer text-left underline underline-offset-2 focus-visible:outline-none",
        )}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          event.stopPropagation();
        }}
        onKeyDown={(event: KeyboardEvent<HTMLAnchorElement>) => {
          if (isNonImeKey(event, "Enter") || event.key === " ") {
            event.stopPropagation();
          }
        }}
      >
        {segmentContent(segment)}
      </RouteAnchor>
    );
  }

  if (segment.em && interactive.onClick) {
    const onClick = interactive.onClick;
    return (
      <span
        key={index}
        role="link"
        tabIndex={0}
        className={cn(
          baseClass,
          "cursor-pointer text-left underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none",
        )}
        onClick={(event: MouseEvent<HTMLSpanElement>) => {
          event.stopPropagation();
          onClick();
        }}
        onKeyDown={(event: KeyboardEvent<HTMLSpanElement>) => {
          if (isNonImeKey(event, "Enter") || event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            onClick();
          }
        }}
      >
        {segmentContent(segment)}
      </span>
    );
  }

  return (
    <span key={index} className={baseClass}>
      {segmentContent(segment)}
    </span>
  );
}

function renderDecoration(
  decoration: TimelineTitleDecoration,
  index: number,
  tone: TimelineTitleTone,
  language: InterfaceLanguage,
): ReactNode {
  const baseClass = cn("shrink-0 whitespace-pre", plainToneClass(tone));

  switch (decoration.kind) {
    case "duration": {
      const durationClass = decoration.em
        ? cn("shrink-0 whitespace-pre tabular-nums", emToneClass(tone))
        : cn(baseClass, "tabular-nums");
      return (
        <span key={index} className={durationClass}>
          {decoration.completedAt !== null ? (
            durationText(
              decoration.completedAt - decoration.startedAt,
              language,
            )
          ) : (
            <LiveDurationText startedAt={decoration.startedAt} />
          )}
        </span>
      );
    }
    case "status": {
      const elapsed =
        decoration.durationMs === null
          ? null
          : durationText(decoration.durationMs, language);
      const toneClass =
        decoration.status === "error" && decoration.emphasis
          ? "text-destructive-text"
          : undefined;
      const label = titleStatusLabel(decoration.status, language);
      return (
        <span
          key={index}
          className={cn(
            "shrink-0 whitespace-pre",
            STATUS_DECORATION_TONE_CLASS,
            "inline-flex items-baseline gap-1 @max-sm/calls:self-center",
          )}
        >
          {elapsed ? <span className="tabular-nums">{elapsed}</span> : null}
          <span
            aria-hidden="true"
            title={label}
            className={cn("hidden self-center @max-sm/calls:block", toneClass)}
          >
            <Icon name={STATUS_ICONS[decoration.status]} className="size-3.5" />
          </span>
          {renderStatusDecorationText(
            label,
            cn("@max-sm/calls:sr-only", toneClass),
          )}
        </span>
      );
    }
    case "summary-status": {
      if (decoration.interruptedCount === 0) return null;
      const text = interruptedCountLabel(decoration.interruptedCount, language);
      return (
        <span
          key={index}
          className={cn(
            "shrink-0 whitespace-pre @max-md/page:self-center",
            STATUS_DECORATION_TONE_CLASS,
          )}
        >
          <span
            aria-hidden="true"
            title={text}
            className="hidden items-center gap-0.5 text-xs tabular-nums @max-md/page:flex"
          >
            <Icon name={STATUS_ICONS.interrupted} className="size-3.5" />
            {decoration.interruptedCount}
          </span>
          {renderStatusDecorationText(text, "@max-md/page:sr-only")}
        </span>
      );
    }
    case "diff-stats": {
      if (tone === "summary") {
        const text = formatDiffStatsText({
          added: decoration.added,
          removed: decoration.removed,
          hideZero: true,
        });
        if (text.length === 0) return null;
        return (
          <span key={index} className={baseClass}>
            {text}
          </span>
        );
      }
      return (
        <DiffStatsTally
          key={index}
          insertions={decoration.added}
          deletions={decoration.removed}
          hideZero
          className="shrink-0"
        />
      );
    }
    case "badge": {
      const badgeClass = badgeToneClass(decoration.tone);
      const hint =
        language === "ru" ? translateRussian(decoration.hint) : decoration.hint;
      return (
        <span
          key={index}
          className="inline-flex shrink-0 items-center self-center align-middle"
          title={hint}
        >
          <Icon
            name={decoration.glyph}
            className={cn("size-3.5", badgeClass)}
            aria-label={hint}
          />
        </span>
      );
    }
    default:
      return assertNever(decoration);
  }
}

export function TimelineTitleView({
  title: sourceTitle,
  onTitleAction,
  wrap = false,
  showNativeTooltip = true,
}: TimelineTitleViewProps) {
  const title = useLocalizedTimelineTitle(sourceTitle);
  const onClick =
    title.action && onTitleAction ? onTitleAction(title.action) : null;
  const language = useLanguage();
  const resolveTitle = useResolveThreadTitle();
  const threadRoutePath = useThreadRoutePath();
  const plainTitle = title.decorations.some(
    (item) => item.kind === "summary-status",
  )
    ? title.segments.map((segment) => segment.text).join(" ")
    : title.segments.some((segment) => segment.link)
      ? resolveTitle(title.plain)
      : title.plain;

  return (
    <span
      className={cn(
        "min-w-0 max-w-full text-sm leading-5",
        wrap
          ? "whitespace-pre-wrap [overflow-wrap:anywhere]"
          : "inline-flex items-baseline gap-1 overflow-hidden whitespace-nowrap",
      )}
      title={showNativeTooltip ? plainTitle : undefined}
    >
      {title.segments.map((segment, index) => {
        const linkHref = segment.link
          ? threadRoutePath(segment.link.threadId, undefined, null)
          : null;
        return (
          <Fragment key={`segment-${index}`}>
            {index > 0 ? " " : null}
            {renderSegment(
              segment,
              index,
              title.tone,
              { onClick, linkHref },
              wrap,
              index === 0 && !wrap && hidesVerbInNarrowCalls(title)
                ? "@max-sm/calls:sr-only"
                : undefined,
            )}
          </Fragment>
        );
      })}
      {title.decorations.map((decoration, index) => (
        <Fragment key={`decoration-${index}`}>
          {" "}
          {renderDecoration(decoration, index, title.tone, language)}
        </Fragment>
      ))}
    </span>
  );
}

export function ExpandableTimelineTitle(props: TimelineTitleViewProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const [expanded, setExpanded] = useState(false);
  const { plain } = useLocalizedTimelineTitle(props.title);
  const overflowing = useIsOverflowing({
    axis: "vertical",
    elementRef: ref,
    enabled: !expanded,
    measurementKey: plain,
  });

  return (
    <span className="block min-w-0 flex-1">
      <span
        ref={ref}
        className={cn("block text-sm leading-5", !expanded && "line-clamp-2")}
      >
        <TimelineTitleView {...props} wrap />
      </span>
      {expanded || overflowing ? (
        <ConversationMessageOverflowToggle
          expanded={expanded}
          onToggle={() => setExpanded((value) => !value)}
        />
      ) : null}
    </span>
  );
}
