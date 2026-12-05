import type Database from "better-sqlite3";
import type { PluginLogger } from "@pult/plugin-sdk";
import { z } from "zod";
import {
  GUIDE_DIFF_MAX_CHARS,
  GUIDE_STEPS_MAX,
  GUIDE_TEXT_MAX_CHARS,
  reviewGuideSchema,
  type GuideFile,
  type GuideState,
  type GuideStep,
  type MergeRequest,
  type ReviewGuide,
} from "../contract.js";
import type { Changes, DiffFile } from "./changes.js";
import { fetchSingleMergeRequest } from "./gitlab-api.js";
import type { HelperAgentAnswer, HelperAgentRun } from "./helper-agent.js";
import type { SourceSession } from "./sync.js";

const DESCRIPTION_MAX_CHARS = 3_000;
export const REMAINING_STEP_TITLE = "Remaining changes";

export interface PromptHunk {
  id: string;
  file: DiffFile;
  index: number;
  header: string;
  patch: string;
}

export function splitHunks(patch: string): { header: string; patch: string }[] {
  const hunks: { header: string; lines: string[] }[] = [];
  for (const line of patch.replace(/\n$/, "").split("\n")) {
    if (line.startsWith("@@")) {
      hunks.push({ header: line, lines: [line] });
      continue;
    }
    hunks.at(-1)?.lines.push(line);
  }
  return hunks.map((hunk) => ({
    header: hunk.header,
    patch: `${hunk.lines.join("\n")}\n`,
  }));
}

function statusLabel(file: DiffFile): string {
  switch (file.status) {
    case "added":
      return "new file";
    case "deleted":
      return "deleted";
    case "renamed":
      return `renamed from ${file.oldPath}`;
    case "modified":
      return "modified";
  }
}

export function buildGuidePrompt(input: {
  ref: string;
  title: string;
  description: string;
  files: readonly DiffFile[];
}): { prompt: string; hunks: Map<string, PromptHunk>; chars: number } {
  const hunks = new Map<string, PromptHunk>();
  const sections: string[] = [];
  let chars = 0;
  for (const file of input.files) {
    if (file.tooLarge) {
      sections.push(`### ${file.path} (${statusLabel(file)}, diff too large to show)`);
      continue;
    }
    const parts = splitHunks(file.patch);
    if (parts.length === 0) {
      sections.push(`### ${file.path} (${statusLabel(file)}, no text changes)`);
      continue;
    }
    const body: string[] = [`### ${file.path} (${statusLabel(file)})`];
    parts.forEach((part, index) => {
      const id = `h${hunks.size + 1}`;
      hunks.set(id, { id, file, index, header: part.header, patch: part.patch });
      body.push(`[${id}]`, part.patch.replace(/\n$/, ""));
      chars += part.patch.length;
    });
    sections.push(body.join("\n"));
  }
  const description = input.description.trim();
  const prompt = [
    `Write a review guide for merge request ${input.ref}: ${input.title}`,
    "",
    "Order the changes so a reviewer can read them top to bottom: start with the foundations (data model, types, core logic), then the code that uses them, then the user interface, and leave configuration, generated files and tests for last unless a test explains the intent best.",
    `Group related hunks into steps, at most ${GUIDE_STEPS_MAX}. Every hunk id in square brackets below must appear in exactly one step.`,
    "",
    "Answer with JSON only, with no prose and no code fence, in exactly this shape:",
    '{"steps":[{"title":"Short title of what to read","why":"One or two sentences: what changed here and why it comes at this point.","hunks":["h1","h2"]}]}',
    "",
    "Do not run tools, read files or change anything: everything you need is below.",
    "",
    description.length === 0
      ? "Description: (none)"
      : `Description:\n${description.slice(0, DESCRIPTION_MAX_CHARS)}`,
    "",
    "Diff:",
    "",
    sections.join("\n\n"),
  ].join("\n");
  return { prompt, hunks, chars };
}

const answerSchema = z.object({
  steps: z.array(
    z.object({
      title: z.string(),
      why: z.string().nullable().optional(),
      hunks: z.array(z.string()),
    }),
  ),
});

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start)
    throw new Error("The agent's answer had no JSON guide.");
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error("The agent's answer was not valid JSON.");
  }
}

function clip(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1)}…`;
}

function filesOf(hunks: readonly PromptHunk[]): GuideFile[] {
  const files: GuideFile[] = [];
  const byPath = new Map<string, PromptHunk[]>();
  for (const hunk of hunks) {
    const list = byPath.get(hunk.file.path);
    if (list === undefined) byPath.set(hunk.file.path, [hunk]);
    else list.push(hunk);
  }
  for (const [path, list] of byPath) {
    list.sort((left, right) => left.index - right.index);
    files.push({
      path,
      oldPath: list[0]!.file.oldPath,
      hunks: list.map((hunk) => ({ header: hunk.header, patch: hunk.patch })),
    });
  }
  return files;
}

export function parseGuideAnswer(
  text: string,
  hunks: ReadonlyMap<string, PromptHunk>,
): GuideStep[] {
  const parsed = answerSchema.safeParse(extractJson(text));
  if (!parsed.success)
    throw new Error("The agent's answer did not match the guide format.");
  const claimed = new Set<string>();
  const steps: GuideStep[] = [];
  for (const step of parsed.data.steps) {
    const picked: PromptHunk[] = [];
    for (const raw of step.hunks) {
      const id = raw.trim().replace(/^\[|\]$/g, "");
      const hunk = hunks.get(id);
      if (hunk === undefined || claimed.has(id)) continue;
      claimed.add(id);
      picked.push(hunk);
    }
    const title = clip(step.title, GUIDE_TEXT_MAX_CHARS);
    if (picked.length === 0 || title.length === 0) continue;
    if (steps.length >= GUIDE_STEPS_MAX) {
      for (const hunk of picked) claimed.delete(hunk.id);
      continue;
    }
    steps.push({
      title,
      why: clip(step.why ?? "", GUIDE_TEXT_MAX_CHARS),
      files: filesOf(picked),
    });
  }
  const rest = [...hunks.values()].filter((hunk) => !claimed.has(hunk.id));
  if (rest.length > 0)
    steps.push({
      title: REMAINING_STEP_TITLE,
      why: "Changes the guide did not place in a step.",
      files: filesOf(rest),
    });
  if (steps.length === 0)
    throw new Error("The agent's answer had no reading steps.");
  return steps;
}

interface GuideRow {
  head_sha: string;
  data: string;
}

type Failure = {
  kind: "failed" | "too_large";
  headSha: string | null;
  message: string;
  chars: number;
};

export interface ReviewGuideDependencies {
  db: Database.Database;
  changes: Pick<Changes, "loadDiff">;
  session: (key: string) => Promise<{
    session: SourceSession;
    projectPath: string;
    iid: number;
  }>;
  lookup: (key: string) => Promise<MergeRequest | null>;
  generate: (input: HelperAgentRun) => Promise<HelperAgentAnswer>;
  refuse: (error: unknown) => never;
  onChanged: (key: string) => void;
  log: PluginLogger;
  now: () => Date;
}

export function createReviewGuides(dependencies: ReviewGuideDependencies) {
  const { db } = dependencies;
  const readRow = db.prepare<[string], GuideRow>(
    "SELECT head_sha, data FROM review_guides WHERE key = ?",
  );
  const writeRow = db.prepare<[string, string, string]>(
    `INSERT INTO review_guides (key, head_sha, data) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET head_sha = excluded.head_sha, data = excluded.data`,
  );
  const running = new Map<
    string,
    { startedAt: string; headSha: string | null; done: Promise<void> }
  >();
  const failures = new Map<string, Failure>();

  function stored(key: string): ReviewGuide | null {
    const row = readRow.get(key);
    if (row === undefined) return null;
    try {
      const parsed = reviewGuideSchema.safeParse(JSON.parse(row.data));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  async function currentHead(key: string): Promise<string | null> {
    const { session, projectPath, iid } = await dependencies.session(key);
    try {
      return (await fetchSingleMergeRequest(session.client, projectPath, iid))
        .refs?.headSha ?? null;
    } catch (error) {
      return dependencies.refuse(error);
    }
  }

  function stateFor(key: string, headSha: string | null): GuideState {
    const previous = stored(key);
    const active = running.get(key);
    if (active !== undefined)
      return {
        state: "generating",
        headSha,
        startedAt: active.startedAt,
        previous,
      };
    const failure = failures.get(key);
    if (failure !== undefined && failure.kind === "too_large")
      return {
        state: "too_large",
        headSha,
        chars: failure.chars,
        limit: GUIDE_DIFF_MAX_CHARS,
        previous,
      };
    if (failure !== undefined)
      return { state: "failed", headSha, message: failure.message, previous };
    if (previous !== null)
      return {
        state: "ready",
        headSha,
        guide: previous,
        stale: headSha !== null && previous.headSha !== headSha,
      };
    return { state: "none", headSha };
  }

  async function start(key: string, regenerate: boolean): Promise<GuideState> {
    const existing = running.get(key);
    if (existing !== undefined) return stateFor(key, existing.headSha);
    const diff = await dependencies.changes.loadDiff(key);
    const previous = stored(key);
    if (
      !regenerate &&
      previous !== null &&
      diff.headSha !== null &&
      previous.headSha === diff.headSha &&
      !failures.has(key)
    )
      return stateFor(key, diff.headSha);
    failures.delete(key);
    if (diff.headSha === null) {
      failures.set(key, {
        kind: "failed",
        headSha: null,
        message: "GitLab did not return the merge request's head commit.",
        chars: 0,
      });
      return stateFor(key, null);
    }
    const mergeRequest = await dependencies.lookup(key);
    const ref = `${diff.projectPath}!${diff.iid}`;
    const { prompt, hunks, chars } = buildGuidePrompt({
      ref,
      title: mergeRequest?.title ?? ref,
      description: mergeRequest?.description ?? "",
      files: diff.files,
    });
    if (chars > GUIDE_DIFF_MAX_CHARS) {
      failures.set(key, {
        kind: "too_large",
        headSha: diff.headSha,
        message: "too large",
        chars,
      });
      return stateFor(key, diff.headSha);
    }
    if (hunks.size === 0) {
      failures.set(key, {
        kind: "failed",
        headSha: diff.headSha,
        message: "The merge request has no text changes to guide through.",
        chars,
      });
      return stateFor(key, diff.headSha);
    }
    const headSha = diff.headSha;
    const startedAt = dependencies.now().toISOString();
    const done = (async () => {
      try {
        const answer = await dependencies.generate({
          title: `Review guide · ${ref}`,
          prompt,
        });
        const guide: ReviewGuide = {
          headSha,
          generatedAt: dependencies.now().toISOString(),
          generatedBy: answer.generatedBy,
          steps: parseGuideAnswer(answer.text, hunks),
        };
        writeRow.run(key, headSha, JSON.stringify(guide));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        dependencies.log.warn(`review guide for ${key} failed: ${message}`);
        failures.set(key, { kind: "failed", headSha, message, chars });
      } finally {
        running.delete(key);
        dependencies.onChanged(key);
      }
    })();
    running.set(key, { startedAt, headSha, done });
    dependencies.onChanged(key);
    return stateFor(key, headSha);
  }

  return {
    async state(key: string): Promise<GuideState> {
      return stateFor(key, await currentHead(key));
    },
    start,
    async wait(key: string): Promise<void> {
      await running.get(key)?.done;
    },
  };
}

export type ReviewGuides = ReturnType<typeof createReviewGuides>;
