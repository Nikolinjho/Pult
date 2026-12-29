import type {
  AgentRequest,
  MergeRequest,
  MergeRequestDiscussion,
  MergeRequestJob,
} from "../contract.js";

export const FAILURE_EXCERPT_MAX_LINES = 40;
const FAILURE_CONTEXT_LINES = 3;
const DESCRIPTION_PROMPT_MAX_CHARS = 2_000;

export function mergeRequestRef(
  mergeRequest: Pick<MergeRequest, "projectPath" | "iid">,
): string {
  return `${mergeRequest.projectPath}!${mergeRequest.iid}`;
}

function quote(text: string): string {
  return text
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
}

function fence(text: string): string {
  const longest = Math.max(
    2,
    ...[...text.matchAll(/`+/g)].map((match) => match[0].length),
  );
  const marker = "`".repeat(longest + 1);
  return `${marker}\n${text}\n${marker}`;
}

function checkoutLine(mergeRequest: MergeRequest): string {
  return `Source branch \`${mergeRequest.sourceBranch}\` → \`${mergeRequest.targetBranch}\`. If this checkout is on another branch, switch to it first: \`git fetch origin ${mergeRequest.sourceBranch} && git switch ${mergeRequest.sourceBranch}\`.`;
}

export type WatchStartReason = "pipeline" | "conflicts";

const WATCH_START_TITLE_MAX_CHARS = 120;

export function watchStartTitle(
  mergeRequest: Pick<MergeRequest, "iid" | "title">,
  reasons: readonly WatchStartReason[],
): string {
  return `Fix ${reasons.join(" and ")} · !${mergeRequest.iid} ${mergeRequest.title}`.slice(
    0,
    WATCH_START_TITLE_MAX_CHARS,
  );
}

const WATCH_START_UNASKED_ATTEMPTS = 2;

export function watchStartPrompt(
  mergeRequest: Pick<MergeRequest, "sourceBranch" | "targetBranch">,
  update: string,
  attempt: number,
): string {
  const intro = [
    update,
    "",
    `Pult started this thread for the update above because no thread was on the source branch. The worktree is a new branch that starts at \`origin/${mergeRequest.sourceBranch}\`, the source branch of the merge request. Its target branch is \`${mergeRequest.targetBranch}\`.`,
    "",
  ];
  if (attempt > WATCH_START_UNASKED_ATTEMPTS)
    return [
      ...intro,
      `Pult already started ${attempt - 1} threads for this merge request, and the problem came back. Do not change the branch. Find the cause, tell the user what you found, and wait for the answer. The user archives this thread.`,
    ].join("\n");
  return [
    ...intro,
    `Fix the failed pipeline or the conflicts in this worktree. Push the result to the merge request with \`git push origin HEAD:${mergeRequest.sourceBranch}\`.`,
    "",
    "Make the decisions yourself. If there is more than one fix, choose the fix that you recommend and report your choice. Make each failed check pass without a skip marker.",
    "",
    "If the pipeline requires an automated code review of the current commits, run the review. If the review has no blockers and no critical findings, publish its result in the merge request without a question. If it has such findings, fix them and run the review one more time.",
    "",
    "Ask the user in this thread only in these cases:",
    "- The two sides of a conflict changed the same logic, and the code does not show which behavior is right.",
    "- You did not find the cause of a failure after two attempts.",
    "- The second review still has blockers or critical findings. Do not publish its result.",
    "",
    "After a question, wait for the answer. The user archives a thread that had a question.",
    "",
    "If you finished the fix without a question to the user, report the cause, the fix and the link to the new pipeline. Then archive this thread with `pult thread archive --self` as your last action.",
  ].join("\n");
}

export function startPrompt(mergeRequest: MergeRequest): string {
  const ref = mergeRequestRef(mergeRequest);
  const reviewOnly =
    mergeRequest.relations.includes("review") &&
    !mergeRequest.relations.includes("authored") &&
    !mergeRequest.relations.includes("assigned");
  const description = mergeRequest.description.trim();
  const lines = [
    reviewOnly
      ? `Review merge request ${ref}: ${mergeRequest.title}`
      : `Work on merge request ${ref}: ${mergeRequest.title}`,
    mergeRequest.webUrl,
    "",
    checkoutLine(mergeRequest),
    "",
    description.length === 0
      ? "(no description)"
      : `Description:\n\n${description.slice(0, DESCRIPTION_PROMPT_MAX_CHARS)}`,
    "",
    `Read the pipeline, approvals and unresolved discussions with \`pult mr show ${ref}\`, the jobs with \`pult mr jobs ${ref}\` and a job log with \`pult mr log ${ref} <job>\`.`,
    "",
    reviewOnly
      ? "Review the change for correctness, missing tests and design issues. Summarize your findings with file and line references. Do not push or post to the merge request unless asked."
      : "Address the failing pipeline and unresolved discussions, if any, in this checkout.",
  ];
  return lines.join("\n");
}

export function discussionPrompt(
  mergeRequest: MergeRequest,
  discussion: MergeRequestDiscussion,
): string {
  const ref = mergeRequestRef(mergeRequest);
  const where =
    discussion.position === null
      ? "on the merge request"
      : `on \`${discussion.position.path}:${discussion.position.line}\``;
  const author = discussion.author.name || discussion.author.username;
  return [
    `Review comment from ${author} ${where} in merge request ${ref}: ${mergeRequest.title}`,
    discussion.noteWebUrl,
    "",
    quote(discussion.body),
    "",
    checkoutLine(mergeRequest),
    "",
    "Fix what the comment asks for in this checkout. Do not reply to or resolve the discussion unless asked; summarize what you changed.",
  ].join("\n");
}

export function failureExcerpt(
  tail: string,
  failedLines: readonly number[],
): string {
  const lines = tail.replace(/\n+$/, "").split("\n");
  if (failedLines.length === 0)
    return lines.slice(-FAILURE_EXCERPT_MAX_LINES).join("\n");
  const keep = new Set<number>();
  for (const index of failedLines) {
    for (
      let line = Math.max(0, index - FAILURE_CONTEXT_LINES);
      line <= Math.min(lines.length - 1, index + FAILURE_CONTEXT_LINES);
      line++
    )
      keep.add(line);
  }
  const ordered = [...keep].sort((left, right) => left - right);
  const picked = ordered.slice(-FAILURE_EXCERPT_MAX_LINES);
  const out: string[] = [];
  let previous = -1;
  for (const index of picked) {
    if (previous !== -1 && index !== previous + 1) out.push("…");
    out.push(lines[index]!);
    previous = index;
  }
  return out.join("\n");
}

export function jobPrompt(
  mergeRequest: MergeRequest,
  job: MergeRequestJob,
  excerpt: string,
): string {
  const ref = mergeRequestRef(mergeRequest);
  const pipeline =
    mergeRequest.pipeline === null
      ? ""
      : ` in pipeline #${mergeRequest.pipeline.id}`;
  return [
    `Job \`${job.name}\` (stage ${job.stage}) ${job.status === "failed" ? "failed" : `is ${job.status}`}${pipeline} of merge request ${ref}: ${mergeRequest.title}`,
    job.webUrl,
    "",
    "Failure excerpt:",
    fence(excerpt.length === 0 ? "(empty log)" : excerpt),
    "",
    `Read the full log tail with \`pult mr log ${ref} ${job.id}\`.`,
    checkoutLine(mergeRequest),
    "",
    "Find the cause and fix it in this checkout. Summarize what you changed.",
  ].join("\n");
}

export function linePrompt(
  mergeRequest: MergeRequest,
  request: Extract<AgentRequest, { kind: "line" }>,
): string {
  const ref = mergeRequestRef(mergeRequest);
  const range =
    request.startLine !== undefined && request.startLine < request.line
      ? `${request.startLine}-${request.line}`
      : String(request.line);
  const where = `\`${request.path}:${range}\`${request.side === "old" ? " (a removed line)" : ""}`;
  const excerpt = request.excerpt.trim();
  return [
    `Question about ${where} in merge request ${ref}: ${mergeRequest.title}`,
    mergeRequest.webUrl,
    "",
    quote(request.question.trim()),
    ...(excerpt.length === 0 ? [] : ["", "Lines:", fence(excerpt)]),
    "",
    checkoutLine(mergeRequest),
    "",
    "Answer the question. If it points at a problem, fix it in this checkout and summarize what you changed. Do not post to the merge request unless asked.",
  ].join("\n");
}
