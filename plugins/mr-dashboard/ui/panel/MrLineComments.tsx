import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
  type Dispatch,
  type SetStateAction,
} from "react";
import { toast } from "sonner";
import { DiffFileLineCommentsProvider } from "@pult/shared-ui/git-diff/line-comments";
import type { ExperimentalDiffLineComments } from "@pult/plugin-sdk";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { DiffSide } from "../../contract";
import { errorText, useMrDashboardMutation, useThreadLink } from "../queries";
import { usePanelLanguage } from "./language";
import { useAskAgent } from "./parts";

interface LineDraft {
  id: string;
  path: string;
  side: DiffSide;
  startLine: number;
  line: number;
  excerpt: string;
  body: string;
}

interface CommentScope {
  mrKey: string;
  headSha: string | null;
  oldPaths: ReadonlyMap<string, string>;
  drafts: LineDraft[];
  setDrafts: Dispatch<SetStateAction<LineDraft[]>>;
}

const Scope = createContext<CommentScope | null>(null);

export function MrLineComments({
  mrKey,
  headSha,
  files,
  children,
}: {
  mrKey: string | null;
  headSha: string | null;
  files: readonly { path: string; oldPath: string }[];
  children: ReactNode;
}) {
  const [drafts, setDrafts] = useState<LineDraft[]>([]);
  const oldPaths = useMemo(
    () => new Map(files.map((file) => [file.path, file.oldPath])),
    [files],
  );
  const scope = useMemo(
    () =>
      mrKey === null ? null : { mrKey, headSha, oldPaths, drafts, setDrafts },
    [mrKey, headSha, oldPaths, drafts],
  );
  return (
    <Scope.Provider value={scope}>
      <DiffFileLineCommentsProvider useLineComments={useLineComments}>
        {children}
      </DiffFileLineCommentsProvider>
    </Scope.Provider>
  );
}

function useLineComments(
  path: string,
): ExperimentalDiffLineComments | undefined {
  const scope = useContext(Scope);
  return useMemo<ExperimentalDiffLineComments | undefined>(() => {
    const oldPath = scope?.oldPaths.get(path);
    if (!scope || oldPath === undefined) return undefined;
    const { mrKey, headSha, drafts, setDrafts } = scope;
    const fileDrafts = drafts.filter((draft) => draft.path === path);
    return {
      anchors: fileDrafts.map(({ id, side, line }) => ({ id, side, line })),
      onRequest(request) {
        const id = JSON.stringify([path, request.side, request.endLine]);
        const draft: LineDraft = {
          id,
          path,
          side: request.side,
          startLine: request.startLine,
          line: request.endLine,
          excerpt: request.lines
            .map((line) => line.prefix + line.text)
            .join("\n"),
          body: "",
        };
        setDrafts((current) =>
          current.some((entry) => entry.id === id)
            ? current
            : [...current, draft],
        );
      },
      render(anchor) {
        const draft = fileDrafts.find((d) => d.id === anchor.id);
        if (!draft) return null;
        return (
          <LineCommentBox
            key={draft.id}
            mrKey={mrKey}
            oldPath={oldPath}
            headSha={headSha}
            draft={draft}
            onChange={(body) =>
              setDrafts((current) =>
                current.map((d) => (d.id === draft.id ? { ...d, body } : d)),
              )
            }
            onDone={() =>
              setDrafts((current) => current.filter((d) => d.id !== draft.id))
            }
          />
        );
      },
    };
  }, [scope, path]);
}

export function LineCommentHint() {
  const { t } = usePanelLanguage();
  return (
    <span className="text-xs text-muted-foreground">
      {t("Click a line number to comment")}
    </span>
  );
}

function LineCommentBox({
  mrKey,
  headSha,
  oldPath,
  draft,
  onChange,
  onDone,
}: {
  mrKey: string;
  headSha: string | null;
  oldPath: string;
  draft: LineDraft;
  onChange: (body: string) => void;
  onDone: () => void;
}) {
  const { t } = usePanelLanguage();
  const comment = useMrDashboardMutation("commentOnLine");
  const agent = useAskAgent();
  const { link, isLoading } = useThreadLink(mrKey);
  const thread = link?.thread;
  const noProject = link?.projectId === null;
  const busy = comment.isPending || agent.isPending;
  const { path, side, startLine, line, body, excerpt } = draft;
  const disabled = busy || !body.trim();
  const range = startLine < line;
  async function ask(newThread: boolean) {
    if (disabled || (!newThread && !thread)) return;
    const sent = await agent.ask({
      key: mrKey,
      threadId: newThread ? null : (thread?.threadId ?? null),
      request: {
        kind: "line",
        path: side === "old" ? oldPath : path,
        side,
        line,
        ...(range ? { startLine } : {}),
        excerpt: excerpt.slice(0, 20000),
        question: body,
        ...(newThread ? { newThread: true } : {}),
      },
      openThread: newThread,
    });
    if (sent) onDone();
  }
  async function post() {
    if (disabled) return;
    try {
      await comment.mutate({
        key: mrKey,
        path,
        oldPath,
        side,
        line,
        body,
        ...(headSha ? { headSha } : {}),
      });
      toast.success(t("Comment posted to GitLab"));
      onDone();
    } catch (error) {
      toast.error(t(errorText(error)));
    }
  }
  return (
    <div className="m-2 flex flex-col gap-2 rounded-lg border border-border bg-card p-3 font-sans">
      <p className="text-xs text-muted-foreground">
        {t("New comment on line")} {range ? `${startLine}–${line}` : line}
        {side === "old" ? t(" (removed)") : ""}
      </p>
      <Textarea
        autoFocus
        value={body}
        rows={2}
        maxLength={10000}
        disabled={busy}
        aria-label={t("Comment")}
        placeholder={t("Comment or question…")}
        onChange={(event) => onChange(event.target.value)}
      />
      {range && (
        <span className="text-xs text-muted-foreground">
          {t("Comment on the last line of the selection")}
        </span>
      )}
      {noProject && (
        <span className="text-xs text-muted-foreground">
          {t("Add this GitLab project to Pult to start a thread.")}
        </span>
      )}
      <div className="flex flex-wrap justify-end gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={onDone}
        >
          {t("Cancel")}
        </Button>
        {thread && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => void ask(false)}
          >
            {t("Ask agent")}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled || isLoading || noProject}
          onClick={() => void ask(true)}
        >
          {t("Start thread")}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={disabled}
          onClick={() => void post()}
        >
          {t("Post to GitLab")}
        </Button>
      </div>
    </div>
  );
}
