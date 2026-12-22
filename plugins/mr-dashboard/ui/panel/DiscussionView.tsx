import { usePanelLanguage } from "./language";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  experimental_Diff as Diff,
  usePultNavigate,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import type {
  Application,
  DiscussionDiff,
  DisplaySettings,
  MergeRequest,
  MergeRequestDiscussion,
  MergeRequestThreadLink,
} from "../../contract";
import {
  errorText,
  useDiscussionDiff,
  useMergeRequestDetail,
  useMrDashboardMutation,
  useThreadLink,
} from "../queries";
import { lineInPatch, relativeTime } from "./format";
import { GitlabMarkdown } from "./GitlabMarkdown";
import { discussionTarget } from "./MergeRequestDetail";
import { useAskAgent, type PanelNavigate } from "./parts";
import { FIRST_DISCUSSION } from "./route";
import { Breadcrumb, ViewBar } from "./ViewBar";

export function DiscussionView({
  mergeRequestKey,
  discussionId,
  fallback,
  application,
  display,
  now,
  onNavigate,
}: {
  mergeRequestKey: string;
  discussionId: string;
  fallback: MergeRequest | null;
  application: Application | null;
  display: DisplaySettings | null;
  now: number;
  onNavigate: PanelNavigate;
}) {
  const { t } = usePanelLanguage();
  const detail = useMergeRequestDetail(mergeRequestKey);
  const { link, isLoading: linkLoading } = useThreadLink(mergeRequestKey);
  const navigate = usePultNavigate();
  const mergeRequest = detail.data?.mergeRequest ?? fallback;
  const discussions = detail.data?.discussions ?? [];
  const first =
    discussionId === FIRST_DISCUSSION ? (discussions[0] ?? null) : null;
  const resolvingFirst =
    discussionId === FIRST_DISCUSSION && detail.data !== undefined;
  const resolvedFirst = useRef<string | null>(null);
  useEffect(() => {
    if (
      !resolvingFirst ||
      linkLoading ||
      resolvedFirst.current === mergeRequestKey
    )
      return;
    resolvedFirst.current = mergeRequestKey;
    if (first === null) {
      onNavigate({ view: "list", key: mergeRequestKey }, { replace: true });
      return;
    }
    const target = discussionTarget({ discussion: first, display, link });
    if (target.kind === "site") {
      navigate.openUrl(target.url);
      onNavigate({ view: "list", key: mergeRequestKey }, { replace: true });
      return;
    }
    onNavigate(
      { view: "discussion", key: mergeRequestKey, discussionId: first.id },
      { replace: true },
    );
  }, [
    resolvingFirst,
    linkLoading,
    first,
    display,
    link,
    navigate,
    onNavigate,
    mergeRequestKey,
  ]);
  const index = discussions.findIndex((entry) => entry.id === discussionId);
  const discussion = index === -1 ? null : discussions[index]!;
  const back = () => onNavigate({ view: "list", key: mergeRequestKey });
  const go = (offset: number) => {
    const next =
      discussions[(index + offset + discussions.length) % discussions.length];
    if (next !== undefined)
      onNavigate({
        view: "discussion",
        key: mergeRequestKey,
        discussionId: next.id,
      });
  };
  const location =
    discussion?.position == null
      ? t("Discussion")
      : `${discussion.position.path}:${discussion.position.line}`;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar
        breadcrumb={
          <Breadcrumb
            parent={`${application?.name ?? mergeRequest?.projectPath ?? t("Merge request")} › !${mergeRequest?.iid ?? ""}`}
            onParent={back}
            trail={[t("Changes")]}
            current={location}
          />
        }
      >
        {discussions.length > 1 ? (
          <>
            <Button size="sm" variant="outline" onClick={() => go(-1)}>
              {t("‹ Prev")}
            </Button>
            <Button size="sm" variant="outline" onClick={() => go(1)}>
              {t("Next ›")}
            </Button>
          </>
        ) : null}
        {discussion !== null ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate.openUrl(discussion.noteWebUrl)}
          >
            {t("Open on site ↗")}
          </Button>
        ) : null}
      </ViewBar>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {detail.data === undefined ? (
          detail.error !== null ? (
            <p className="text-xs text-destructive-text" role="alert">
              {errorText(detail.error)}
            </p>
          ) : (
            <Skeleton className="h-40 w-full" />
          )
        ) : discussion === null || mergeRequest === null ? (
          <div className="space-y-2 text-sm text-muted-foreground">
            <p>{t("This discussion is resolved or no longer exists.")}</p>
            <Button size="sm" variant="outline" onClick={back}>
              {t("Back to the merge request")}
            </Button>
          </div>
        ) : (
          <DiscussionBody
            key={discussion.id}
            mergeRequest={mergeRequest}
            discussion={discussion}
            position={index + 1}
            total={discussions.length}
            link={link}
            now={now}
            onResolved={() => {
              const rest = discussions.filter(
                (entry) => entry.id !== discussion.id,
              );
              const next = rest[Math.min(index, rest.length - 1)];
              onNavigate(
                next === undefined
                  ? { view: "list", key: mergeRequestKey }
                  : {
                      view: "discussion",
                      key: mergeRequestKey,
                      discussionId: next.id,
                    },
              );
            }}
          />
        )}
      </div>
    </div>
  );
}

function DiscussionBody({
  mergeRequest,
  discussion,
  position,
  total,
  link,
  now,
  onResolved,
}: {
  mergeRequest: MergeRequest;
  discussion: MergeRequestDiscussion;
  position: number;
  total: number;
  link: MergeRequestThreadLink | null;
  now: number;
  onResolved: () => void;
}) {
  const { t, ru } = usePanelLanguage();
  const environmentId = link?.thread?.environmentId ?? null;
  const diff = useDiscussionDiff(
    environmentId === null || discussion.position === null
      ? null
      : {
          key: mergeRequest.key,
          environmentId,
          path: discussion.position.path,
        },
  );
  const card = (
    <InlineDiscussion
      mergeRequest={mergeRequest}
      discussion={discussion}
      link={link}
      now={now}
      onResolved={onResolved}
    />
  );
  const header = (
    <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-3 py-1.5 font-mono text-xs text-muted-foreground">
      <span className="min-w-0 wrap-anywhere">
        {discussion.position?.path ?? t("Merge request")}
      </span>
      <span className="ml-auto shrink-0 font-sans tabular-nums">
        {ru
          ? `Комментарий ${position} из ${total}`
          : `comment ${position} of ${total}`}
      </span>
    </div>
  );
  if (discussion.position === null || environmentId === null)
    return (
      <div className="overflow-hidden rounded-lg border border-border">
        {header}
        <div className="p-3">
          {environmentId === null ? (
            <p className="mb-2 text-xs wrap-anywhere text-muted-foreground">
              {ru
                ? `У ветки ${mergeRequest.sourceBranch} нет треда. Изменения недоступны.`
                : `No thread is on ${mergeRequest.sourceBranch}, so there is no diff to show.`}
            </p>
          ) : null}
          {card}
        </div>
      </div>
    );
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      {header}
      <DiffWithDiscussion
        diff={diff.data}
        error={diff.error === null ? null : errorText(diff.error)}
        line={discussion.position.line}
        path={discussion.position.path}
        environmentId={environmentId}
        discussionId={discussion.id}
        card={card}
      />
    </div>
  );
}

function DiffWithDiscussion({
  diff,
  error,
  line,
  path,
  environmentId,
  discussionId,
  card,
}: {
  diff: DiscussionDiff | undefined;
  error: string | null;
  line: number;
  path: string;
  environmentId: string;
  discussionId: string;
  card: ReactNode;
}) {
  const { t, ru } = usePanelLanguage();
  const navigate = usePultNavigate();
  const openFile = (
    <Button
      size="sm"
      variant="outline"
      onClick={() =>
        navigate.experimental_openFilePreview({
          target: { kind: "workspace", environmentId, path },
          location: { kind: "line", line, column: null },
        })
      }
    >
      {t("Open file at line")} {line}
    </Button>
  );
  if (diff === undefined) {
    if (error !== null)
      return (
        <div className="space-y-2 p-3">
          <p className="text-xs text-destructive-text" role="alert">
            {error}
          </p>
          {card}
        </div>
      );
    return (
      <div className="p-3">
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }
  if (diff.outcome !== "available" || !lineInPatch(diff.patch, line)) {
    const notice =
      diff.outcome === "unavailable"
        ? diff.message
        : diff.outcome === "not_changed"
          ? t("This file has no changes in the thread's environment.")
          : ru
            ? `Строка ${line} не менялась в environment треда.`
            : `Line ${line} is outside the changed lines in the thread's environment.`;
    return (
      <div className="space-y-2 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-muted-foreground">{notice}</p>
          {openFile}
        </div>
        {diff.outcome === "available" ? (
          <Diff patch={diff.patch} path={diff.path} />
        ) : null}
        {card}
      </div>
    );
  }
  return (
    <Diff
      patch={diff.patch}
      path={diff.path}
      experimental_lineComments={{
        anchors: [{ id: discussionId, side: "new", line }],
        render: () => <div className="px-3 py-2">{card}</div>,
        onRequest: () => {
          toast(t("Start new discussions on the source site."));
        },
      }}
    />
  );
}

function InlineDiscussion({
  mergeRequest,
  discussion,
  link,
  now,
  onResolved,
}: {
  mergeRequest: MergeRequest;
  discussion: MergeRequestDiscussion;
  link: MergeRequestThreadLink | null;
  now: number;
  onResolved: () => void;
}) {
  const { t, ru } = usePanelLanguage();
  const [reply, setReply] = useState("");
  const replyMutation = useMrDashboardMutation("replyToDiscussion");
  const resolveMutation = useMrDashboardMutation("resolveDiscussion");
  const agent = useAskAgent();
  const threadId = link?.thread?.threadId ?? null;
  const notesLabel =
    discussion.notesCount > 1
      ? ru
        ? ` · Комментариев — ${discussion.notesCount}`
        : ` · ${discussion.notesCount} notes`
      : "";
  return (
    <div className="rounded-lg bg-card p-3 font-sans">
      <p className="mb-1 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">
          {discussion.author.name || discussion.author.username}
        </span>
        {" · "}
        {relativeTime(discussion.createdAt, now, ru)}
        {ru ? "" : " ago"}
        {notesLabel}
      </p>
      <GitlabMarkdown
        body={discussion.body}
        mergeRequest={mergeRequest}
        size="message"
      />
      <form
        className="mt-2 flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (reply.trim().length === 0) return;
          replyMutation
            .mutate({
              key: mergeRequest.key,
              discussionId: discussion.id,
              body: reply,
            })
            .then(() => {
              setReply("");
              toast.success(t("Reply posted"));
            })
            .catch((error: unknown) => toast.error(errorText(error)));
        }}
      >
        <Textarea
          disabled={replyMutation.isPending}
          value={reply}
          onChange={(event) => setReply(event.target.value)}
          placeholder={t("Reply…")}
          rows={2}
          aria-label={t("Reply")}
        />
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={reply.trim().length === 0 || replyMutation.isPending}
          >
            {t("Reply")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={resolveMutation.isPending}
            onClick={() => {
              resolveMutation
                .mutate({
                  key: mergeRequest.key,
                  discussionId: discussion.id,
                  resolved: true,
                })
                .then(() => {
                  toast.success(t("Resolved"));
                  onResolved();
                })
                .catch((error: unknown) => toast.error(errorText(error)));
            }}
          >
            {t("Resolve")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={agent.isPending}
            onClick={() => {
              void agent.ask({
                key: mergeRequest.key,
                threadId,
                request: { kind: "discussion", discussionId: discussion.id },
                openThread: false,
              });
            }}
          >
            {t("Fix with agent")}
          </Button>
        </div>
      </form>
    </div>
  );
}
