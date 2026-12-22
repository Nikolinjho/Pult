import type {
  ApprovalPendingInteraction,
  PendingInteraction,
  ProviderPendingInteraction,
} from "@pult/domain";
import { ThreadPendingInteractionBanners } from "@/components/thread/pending-interactions/ThreadPendingInteractionBanner";
import { PendingInteractionRunControls } from "@/components/thread/pending-interactions/PendingInteractionRunControls";
import { StoryCard, StoryRow } from "../../../../.ladle/story-card";

export default {
  title: "thread/Pending Interaction/Approval",
};

function PromptStage({ children }: { children: React.ReactNode }) {
  return <div className="w-full max-w-[760px]">{children}</div>;
}

function basePendingInteraction(): Omit<
  ProviderPendingInteraction,
  "payload" | "resolution"
> {
  return {
    id: "pi_demo",
    threadId: "thr_qfk8ksbxkk",
    turnId: "turn_demo",
    providerId: "codex",
    providerThreadId: "provider-thread-demo",
    providerRequestId: "request-demo",
    status: "pending",
    statusReason: null,
    createdAt: 1,
    resolvedAt: null,
  };
}

const commandApproval: PendingInteraction = {
  ...basePendingInteraction(),
  resolution: null,
  payload: {
    kind: "approval",
    subject: {
      kind: "command",
      itemId: "item_cmd",
      command: "git push origin pult/promptbox-stories",
      cwd: "/workspace/pult",
      actions: [],
      sessionGrant: null,
    },
    reason: "Run a command that updates the remote",
    availableDecisions: ["allow_once", "allow_for_session", "deny"],
  },
};

const longCommandApproval: PendingInteraction = {
  ...basePendingInteraction(),
  resolution: null,
  id: "pi_demo_long",
  payload: {
    kind: "approval",
    subject: {
      kind: "command",
      itemId: "item_cmd_long",
      command:
        "pnpm exec turbo run typecheck --filter=@pult/app --filter=@pult/server --filter=@pult/domain --filter=@pult/server-contract --force",
      cwd: "/workspace/pult",
      actions: [],
      sessionGrant: null,
    },
    reason: "Run a long monorepo typecheck across multiple packages",
    availableDecisions: ["allow_once", "allow_for_session", "deny"],
  },
};

const chainedCommandApproval: PendingInteraction = {
  ...basePendingInteraction(),
  resolution: null,
  id: "pi_demo_chained",
  payload: {
    kind: "approval",
    subject: {
      kind: "command",
      itemId: "item_cmd_chained",
      command:
        "cd apps/app && pnpm exec vitest run src/components/thread/pending-interactions 2>&1 | tail -40 && git status --short",
      cwd: "/workspace/pult",
      actions: [],
      sessionGrant: null,
    },
    reason: "Run the pending interaction tests",
    availableDecisions: ["allow_once", "allow_for_session", "deny"],
  },
};

const multiLineCommandApproval: PendingInteraction = {
  ...basePendingInteraction(),
  resolution: null,
  id: "pi_demo_multiline",
  providerId: "acp-cursor",
  payload: {
    kind: "approval",
    subject: {
      kind: "command",
      itemId: "item_cmd_multiline",
      command:
        "`python3 -m unittest discover -s tests 2>&1 | tail -20\necho '=== bash -n ==='\nbash -n install.sh && echo OK\necho '=== watcher untouched ==='\ngit diff --stat -- watcher.py\necho '=== live telemetry flag untouched? ==='\nif [ -f \"$HOME/.immortal-agents/telemetry\" ]; then echo LIVE_FLAG_EXISTS; else echo LIVE_FLAG_ABSENT; fi`",
      cwd: "/workspace/project",
      actions: [
        {
          type: "unknown",
          command:
            "`python3 -m unittest discover -s tests 2>&1 | tail -20\necho '=== bash -n ==='\nbash -n install.sh && echo OK\necho '=== watcher untouched ==='\ngit diff --stat -- watcher.py\necho '=== live telemetry flag untouched? ==='\nif [ -f \"$HOME/.immortal-agents/telemetry\" ]; then echo LIVE_FLAG_EXISTS; else echo LIVE_FLAG_ABSENT; fi`",
        },
      ],
      sessionGrant: null,
    },
    reason: "Not in allowlist: bash -n install.sh",
    availableDecisions: ["allow_once", "allow_for_session", "deny"],
  },
};

const resolvingCommandApproval: PendingInteraction = {
  ...commandApproval,
  id: "pi_demo_resolving",
  status: "resolving",
  resolution: {
    decision: "allow_for_session",
    grantedPermissions: null,
  },
};

const fileChange: ApprovalPendingInteraction = {
  ...basePendingInteraction(),
  resolution: null,
  id: "pi_demo_file",
  payload: {
    kind: "approval",
    subject: {
      kind: "file_change",
      itemId: "item_file",
      writeScope: null,
      sessionGrant: null,
    },
    reason: null,
    availableDecisions: ["allow_once", "allow_for_session", "deny"],
  },
};

const fileChangeWithDiffs: ApprovalPendingInteraction = {
  ...fileChange,
  id: "pi_demo_file_diffs",
  fileChanges: [
    {
      path: "/workspace/garden/apps/planner/src/components/calendar/SowingCalendar.tsx",
      kind: "update",
      diff: [
        "@@ -12,7 +12,9 @@ export function SowingCalendar() {",
        "   const beds = useBeds();",
        '-  const month = "March";',
        "+  const month = useCurrentMonth();",
        "+  const frost = useFrostForecast(month);",
        "+",
        "   return (",
        "-    <Calendar month={month} beds={beds} />",
        "+    <Calendar month={month} beds={beds} frost={frost} />",
        "   );",
        " }",
        "",
      ].join("\n"),
    },
    {
      path: "/workspace/garden/apps/planner/src/hooks/useFrostForecast.ts",
      kind: "add",
      diff: [
        "export function useFrostForecast(month: string) {",
        "  return forecasts[month] ?? null;",
        "}",
        "",
      ].join("\n"),
    },
    {
      path: "/workspace/garden/apps/planner/src/hooks/legacyForecast.ts",
      kind: "delete",
      diff: "export const legacyForecast = null;\n",
    },
  ],
};

const singleFileChange: ApprovalPendingInteraction = {
  ...fileChangeWithDiffs,
  id: "pi_demo_file_single",
  fileChanges: fileChangeWithDiffs.fileChanges?.slice(0, 1),
};

const fileChangeWriteFolder: ApprovalPendingInteraction = {
  ...fileChange,
  id: "pi_demo_file_folder",
  payload: {
    ...fileChange.payload,
    subject: {
      kind: "file_change",
      itemId: "item_file_folder",
      writeScope: "/workspace/garden/apps/planner/src/components/calendar",
      sessionGrant: null,
    },
  },
};

const permissionGrant: PendingInteraction = {
  ...basePendingInteraction(),
  resolution: null,
  id: "pi_demo_perm",
  payload: {
    kind: "approval",
    subject: {
      kind: "permission_grant",
      itemId: "item_perm",
      toolName: null,
      allowOnceScope: "turn",
      permissions: {
        network: null,
        fileSystem: {
          read: [
            "/workspace/pult/apps/app",
            "/workspace/pult/packages/shared-ui/src/components/ui/resource",
          ],
          write: ["/workspace/pult/apps/app/src/components/promptbox"],
        },
      },
    },
    reason: "Need promptbox write access for the banner refactor",
    availableDecisions: ["allow_once", "allow_for_session", "deny"],
  },
};

const toolUse: PendingInteraction = {
  ...basePendingInteraction(),
  resolution: null,
  id: "pi_demo_tool_use",
  providerId: "acp",
  payload: {
    kind: "approval",
    subject: {
      kind: "tool_use",
      itemId: "call_tool_use",
      tool: "mcp__github__create_issue",
      presentation: {
        label: { pending: "Creating issue", completed: "Created issue" },
        icon: { glyph: "Globe" },
        title: "acme/widgets · Banner clips long titles",
        detail: "Opens a **bug** issue with the repro steps from this thread.",
        tint: { light: "#2563eb", dark: "#93c5fd" },
      },
    },
    reason: null,
    availableDecisions: ["allow_once", "allow_for_session", "deny"],
  },
};

export function Overview() {
  return (
    <StoryCard className="m-0 p-4">
      <StoryRow
        className="grid-cols-1 gap-y-2 px-0 md:grid-cols-[210px_minmax(0,1fr)]"
        label="command approval"
        hint="collapse the card to see its kind and command in one line; a failed decision keeps the card open and names the next step"
      >
        <PromptStage>
          <ThreadPendingInteractionBanners
            interactions={[commandApproval]}
            threadId={commandApproval.threadId}
          />
        </PromptStage>
      </StoryRow>
      <StoryRow
        className="grid-cols-1 gap-y-2 px-0 md:grid-cols-[210px_minmax(0,1fr)]"
        label="command approval (long command)"
        hint="long command scrolls inside the pre block"
      >
        <PromptStage>
          <ThreadPendingInteractionBanners
            interactions={[longCommandApproval]}
            threadId={longCommandApproval.threadId}
          />
        </PromptStage>
      </StoryRow>
      <StoryRow
        className="grid-cols-1 gap-y-2 px-0 md:grid-cols-[210px_minmax(0,1fr)]"
        label="command approval (chained one-liner)"
        hint="each chained command starts on its own line"
      >
        <PromptStage>
          <ThreadPendingInteractionBanners
            interactions={[chainedCommandApproval]}
            threadId={chainedCommandApproval.threadId}
          />
        </PromptStage>
      </StoryRow>
      <StoryRow
        className="grid-cols-1 gap-y-2 px-0 md:grid-cols-[210px_minmax(0,1fr)]"
        label="command approval (multi-line script)"
        hint="open the card: the preview caps at four lines with a Show more control, and the script is not repeated as an action line"
      >
        <PromptStage>
          <ThreadPendingInteractionBanners
            interactions={[multiLineCommandApproval]}
            threadId={multiLineCommandApproval.threadId}
          />
        </PromptStage>
      </StoryRow>
      <StoryRow
        className="grid-cols-1 gap-y-2 px-0 md:grid-cols-[210px_minmax(0,1fr)]"
        label="resolving"
        hint="user submitted a decision; banner shows Delivering pill and disables interaction"
      >
        <PromptStage>
          <ThreadPendingInteractionBanners
            interactions={[resolvingCommandApproval]}
            threadId={resolvingCommandApproval.threadId}
          />
        </PromptStage>
      </StoryRow>
      <StoryRow
        className="grid-cols-1 gap-y-2 px-0 md:grid-cols-[210px_minmax(0,1fr)]"
        label="file change (several files)"
        hint="each file has its counts and its diff before the decision"
      >
        <PromptStage>
          <ThreadPendingInteractionBanners
            interactions={[fileChangeWithDiffs]}
            threadId={fileChangeWithDiffs.threadId}
          />
        </PromptStage>
      </StoryRow>
      <StoryRow
        className="grid-cols-1 gap-y-2 px-0 md:grid-cols-[210px_minmax(0,1fr)]"
        label="file change (one file)"
        hint="the diff is open; no total row"
      >
        <PromptStage>
          <ThreadPendingInteractionBanners
            interactions={[singleFileChange]}
            threadId={singleFileChange.threadId}
          />
        </PromptStage>
      </StoryRow>
      <StoryRow
        className="grid-cols-1 gap-y-2 px-0 md:grid-cols-[210px_minmax(0,1fr)]"
        label="file change (folder only)"
        hint="the provider sent no files, so the card shows the write folder"
      >
        <PromptStage>
          <ThreadPendingInteractionBanners
            interactions={[fileChangeWriteFolder]}
            threadId={fileChangeWriteFolder.threadId}
          />
        </PromptStage>
      </StoryRow>
      <StoryRow
        className="grid-cols-1 gap-y-2 px-0 md:grid-cols-[210px_minmax(0,1fr)]"
        label="file change (no details)"
        hint="no files and no folder: no detail block and no internal id"
      >
        <PromptStage>
          <ThreadPendingInteractionBanners
            interactions={[fileChange]}
            threadId={fileChange.threadId}
          />
        </PromptStage>
      </StoryRow>
      <StoryRow
        className="grid-cols-1 gap-y-2 px-0 md:grid-cols-[210px_minmax(0,1fr)]"
        label="permission grant"
        hint="write paths first, then read paths, each in full"
      >
        <PromptStage>
          <ThreadPendingInteractionBanners
            interactions={[permissionGrant]}
            threadId={permissionGrant.threadId}
          />
        </PromptStage>
      </StoryRow>
      <StoryRow
        className="grid-cols-1 gap-y-2 px-0 md:grid-cols-[210px_minmax(0,1fr)]"
        label="tool use"
        hint="a generic tool call (MCP, provider-native) described by the bridge's presentation alone"
      >
        <PromptStage>
          <ThreadPendingInteractionBanners
            interactions={[toolUse]}
            threadId={toolUse.threadId}
          />
        </PromptStage>
      </StoryRow>
    </StoryCard>
  );
}

export function CompactPermissions() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4">
      <ThreadPendingInteractionBanners
        interactions={[permissionGrant]}
        threadId={permissionGrant.threadId}
      />
      <ThreadPendingInteractionBanners
        interactions={[commandApproval]}
        threadId={commandApproval.threadId}
      />
    </div>
  );
}

export function MixedRequests() {
  const interactions = [
    permissionGrant,
    commandApproval,
    { ...commandApproval, id: "pi_demo_repeat" },
    fileChangeWithDiffs,
    toolUse,
  ];
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 p-4">
      <ThreadPendingInteractionBanners
        interactions={interactions}
        threadId={commandApproval.threadId}
      />
      <PendingInteractionRunControls
        interactionCount={interactions.length}
        isStopping={false}
        onStop={() => {}}
      />
    </div>
  );
}
