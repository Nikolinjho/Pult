import { usePanelLanguage } from "./language";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Markdown, experimental_usePluginId } from "@pult/plugin-sdk/app";
import { observeSharedResize } from "@/lib/shared-resize-observer";
import { cn } from "@/lib/utils";
import type { MergeRequest } from "../../contract";
import {
  buildUploadProxyUrl,
  prepareGitlabMarkdown,
  projectLinksFromMergeRequestUrl,
} from "../../gitlab-markdown";

export const COLLAPSED_LINES = 12;
const COLLAPSE_SLACK_LINES = 2;

export type GitlabMarkdownSize = "message" | "compact";

const SIZE_CLASS: Record<GitlabMarkdownSize, string> = {
  message: "text-sm",
  compact:
    "text-xs [&_h1]:mt-3 [&_h1]:text-base [&_h2]:mt-3 [&_h2]:text-sm [&_h3]:mt-2 [&_h3]:text-xs [&_h4]:mt-2 [&_h4]:text-xs [&_img]:max-h-64",
};

type MergeRequestSource = Pick<
  MergeRequest,
  "webUrl" | "projectPath" | "sourceId"
>;

export function useGitlabMarkdown(
  body: string,
  mergeRequest: MergeRequestSource,
): string {
  const pluginId = experimental_usePluginId();
  const { webUrl, projectPath, sourceId } = mergeRequest;
  return useMemo(() => {
    const links = projectLinksFromMergeRequestUrl(webUrl, projectPath);
    const origin = typeof window === "undefined" ? "" : window.location.origin;
    return prepareGitlabMarkdown(body, {
      links,
      uploadUrl:
        origin === "" || origin === "null"
          ? null
          : (upload) =>
              buildUploadProxyUrl(
                { origin, pluginId },
                { sourceId, projectPath, upload },
              ),
    });
  }, [body, webUrl, projectPath, sourceId, pluginId]);
}

const INTERACTIVE_SELECTOR =
  "a, button, summary, img, input, textarea, select, label, [role='button']";

export function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element && target.closest(INTERACTIVE_SELECTOR) !== null
  );
}

export function GitlabMarkdown({
  body,
  mergeRequest,
  size,
  collapsible = true,
  className,
  onActivate,
}: {
  body: string;
  mergeRequest: MergeRequestSource;
  size: GitlabMarkdownSize;
  collapsible?: boolean;
  className?: string;
  onActivate?: () => void;
}) {
  const content = useGitlabMarkdown(body, mergeRequest);
  const markdown = (
    <Markdown
      content={content}
      className={cn("leading-relaxed", SIZE_CLASS[size])}
    />
  );
  const handleClick =
    onActivate === undefined
      ? undefined
      : (event: MouseEvent<HTMLDivElement>) => {
          if (isInteractiveTarget(event.target)) return;
          if (window.getSelection()?.toString()) return;
          onActivate();
        };
  if (!collapsible)
    return (
      <div className={className} onClick={handleClick}>
        {markdown}
      </div>
    );
  return (
    <CollapsibleBody className={className} onClick={handleClick}>
      {markdown}
    </CollapsibleBody>
  );
}

function CollapsibleBody({
  children,
  className,
  onClick,
}: {
  children: ReactNode;
  className: string | undefined;
  onClick: ((event: MouseEvent<HTMLDivElement>) => void) | undefined;
}) {
  const { t } = usePanelLanguage();
  const content = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = content.current;
    if (element === null) return;
    const measure = (): number | null => {
      const root = element.querySelector("[data-markdown-preview]") ?? element;
      const lineHeight = Number.parseFloat(getComputedStyle(root).lineHeight);
      const line =
        Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 20;
      const max = line * COLLAPSED_LINES;
      return element.scrollHeight > max + line * COLLAPSE_SLACK_LINES
        ? max
        : null;
    };
    setLimit(measure());
    return observeSharedResize(element, { read: measure, write: setLimit });
  }, []);
  const collapsed = limit !== null && !expanded;
  return (
    <div className={className}>
      <div
        data-collapsed={collapsed ? "" : undefined}
        className={cn(collapsed && "overflow-hidden")}
        style={
          collapsed
            ? {
                maxHeight: limit,
                maskImage: "linear-gradient(to bottom, black 75%, transparent)",
              }
            : undefined
        }
        onClick={onClick}
      >
        <div ref={content} className="leading-relaxed">
          {children}
        </div>
      </div>
      {limit !== null ? (
        <button
          type="button"
          aria-expanded={expanded}
          className="mt-1 text-xs text-muted-foreground hover:text-foreground"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? t("Show less") : t("Show more")}
        </button>
      ) : null}
    </div>
  );
}
