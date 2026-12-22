export type TimelineTitleLabelScope = "presentation" | "system";

export interface TimelineTitleLabelOwner {
  kind: "tool" | "form";
  name: string;
}

export const TIMELINE_TITLE_LABELS = {
  presentation: [
    "Agent finished",
    "Asked",
    "Asked a question",
    "Asking a question",
    "Background agent finished",
    "Background command finished",
    "Checked commit to {branch}",
    "Checked merge to {branch}",
    "Checked push to {branch}",
    "Closed agent",
    "Closing agent",
    "Compacted context",
    "Compacting context",
    "Created task",
    "Creating task",
    "Deleted file",
    "Deleting file",
    "Edited file",
    "Edited files",
    "Edited notebook",
    "Editing file",
    "Editing files",
    "Editing notebook",
    "Entered plan mode",
    "Entered worktree",
    "Entering plan mode",
    "Entering worktree",
    "Fetched",
    "Fetched page",
    "Fetching",
    "Fetching page",
    "Finding files",
    "Found files",
    "Generated image",
    "Generating image",
    "Launched subagent",
    "Launching subagent",
    "Leaving worktree",
    "Left worktree",
    "Listed agents",
    "Listed directory",
    "Listed tasks",
    "Listing agents",
    "Listing directory",
    "Listing tasks",
    "Loaded skill",
    "Loading skill",
    "Messaged agent",
    "Messaging agent",
    "Monitored",
    "Monitoring",
    "Moved file",
    "Moved the thread directory",
    "Moving file",
    "Moving the thread directory",
    "Presented plan",
    "Presenting plan",
    "Ran JavaScript",
    "Ran command",
    "Ran skill",
    "Ran tool",
    "Read file",
    "Read shell output",
    "Read task",
    "Read task output",
    "Read todos",
    "Reading file",
    "Reading shell output",
    "Reading task",
    "Reading task output",
    "Reading todos",
    "Requested macOS permissions",
    "Requesting macOS permissions",
    "Reset JavaScript session",
    "Resetting JavaScript session",
    "Responded",
    "Responding",
    "Resumed agent",
    "Resuming agent",
    "Returned structured output",
    "Returning structured output",
    "Running JavaScript",
    "Running agent",
    "Running background agent",
    "Running background command",
    "Running command",
    "Running skill",
    "Running subagent",
    "Running tool",
    "Running workflow",
    "Scheduled wake-up",
    "Scheduling wake-up",
    "Searched",
    "Searched files",
    "Searched the web",
    "Searched tools",
    "Searching",
    "Searching files",
    "Searching the web",
    "Searching tools",
    "Spawned agent",
    "Spawning agent",
    "Started background command",
    "Started subagent",
    "Started workflow",
    "Starting background command",
    "Starting subagent",
    "Starting workflow",
    "Stopped shell",
    "Stopped task",
    "Stopping shell",
    "Stopping task",
    "Subagent finished",
    "Switched mode",
    "Switching mode",
    "Thinking",
    "Thought",
    "Updated plan",
    "Updated task",
    "Updated todos",
    "Updating plan",
    "Updating task",
    "Updating todos",
    "Viewed image",
    "Viewing image",
    "Waited for agents",
    "Waiting for agents",
    "Waiting to commit to {branch}",
    "Waiting to merge into {branch}",
    "Waiting to push to {branch}",
    "Workflow finished",
    "Writing file",
    "Writing plan",
    "Wrote file",
    "Wrote plan",
  ],
  tool: ["Ran {tool}", "Running {tool}"],
  form: ["Submitted {title}", "Waiting for {title}"],
  system: [
    "Command {command} failed",
    "Compacting context",
    "Compacting context…",
    "Configuration warning",
    "Context clear interrupted",
    "Context cleared",
    "Context compacted",
    "Context compaction failed",
    "Context compaction interrupted",
    "Context compaction skipped",
    "Context window exceeded",
    "Deprecation notice",
    "Error event",
    "Live runtime work failed because the provider stopped sending progress",
    "Maximum turns reached",
    "Model fallback: {from} → {to}",
    "Operation interrupted",
    "Operation update",
    "Ownership change completed",
    "Ownership change failed",
    "Provider authorization failed",
    "Provider billing issue",
    "Provider budget exceeded",
    "Provider connection failed",
    "Provider environment resolved",
    "Provider error",
    "Provider failed after too many attempts",
    "Provider internal error",
    "Provider output token limit reached",
    "Provider overloaded",
    "Provider policy blocked request",
    "Provider rate limit reached",
    "Provider rejected request",
    "Provider sandbox error",
    "Provider stream disconnected",
    "Provider turn stopped responding",
    'Provider "{provider}" exited unexpectedly with code {code}',
    'Provider "{provider}" exited unexpectedly with signal {signal}',
    'Provider "{provider}" exited unexpectedly with unknown status',
    "Provisioned thread",
    "Provisioning thread",
    "Provisioning thread failed",
    "Provisioning thread interrupted",
    "Reconnecting... {attempt}/{total}",
    "Stop requested",
    "Stopped because the machine was removed",
    "Stopped manually",
    "Stopped — connection to host was lost",
    "Stopped — host daemon restarted",
    "Stopped — provider turn stopped responding",
    "Structured output retries exhausted",
    "System error",
    "Thread interrupted because Pult restarted",
    "Thread interrupted because the connection to the host was lost",
    "Thread interrupted because the host daemon disconnected",
    "Thread rollback failed",
    "Thread start was interrupted",
    "Turn is not steerable",
    "Unhandled {provider} event",
    "Warning",
  ],
} as const satisfies Record<
  TimelineTitleLabelScope | TimelineTitleLabelOwner["kind"],
  readonly string[]
>;

export interface TimelineTitleLabelMatch {
  template: string;
  values: Readonly<Record<string, string>>;
}

interface LabelMatcher {
  exact: ReadonlySet<string>;
  patterns: readonly { template: string; pattern: RegExp }[];
}

function buildLabelMatcher(labels: readonly string[]): LabelMatcher {
  return {
    exact: new Set(labels.filter((label) => !label.includes("{"))),
    patterns: labels
      .filter((label) => label.includes("{"))
      .map((template) => ({
        template,
        pattern: new RegExp(
          `^${template
            .split(/(\{\w+\})/u)
            .map((part) =>
              part.startsWith("{")
                ? `(?<${part.slice(1, -1)}>.+)`
                : part.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"),
            )
            .join("")}$`,
          "u",
        ),
      })),
  };
}

const LABEL_MATCHERS: Record<keyof typeof TIMELINE_TITLE_LABELS, LabelMatcher> =
  {
    presentation: buildLabelMatcher(TIMELINE_TITLE_LABELS.presentation),
    tool: buildLabelMatcher(TIMELINE_TITLE_LABELS.tool),
    form: buildLabelMatcher(TIMELINE_TITLE_LABELS.form),
    system: buildLabelMatcher(TIMELINE_TITLE_LABELS.system),
  };

function matchLabel(
  text: string,
  { exact, patterns }: LabelMatcher,
): TimelineTitleLabelMatch | null {
  if (exact.has(text)) return { template: text, values: {} };
  for (const { template, pattern } of patterns) {
    const match = pattern.exec(text);
    if (match !== null) return { template, values: { ...match.groups } };
  }
  return null;
}

function isOwnName(value: string, owner: TimelineTitleLabelOwner): boolean {
  return (
    value === owner.name ||
    (owner.kind === "tool" && owner.name.endsWith(`:${value}`))
  );
}

export function matchTimelineTitleLabel(
  text: string,
  scope: TimelineTitleLabelScope,
  owner?: TimelineTitleLabelOwner,
): TimelineTitleLabelMatch | null {
  const known = matchLabel(text, LABEL_MATCHERS[scope]);
  if (known !== null || owner === undefined) return known;
  const own = matchLabel(text, LABEL_MATCHERS[owner.kind]);
  return own !== null &&
    Object.values(own.values).every((value) => isOwnName(value, owner))
    ? own
    : null;
}
