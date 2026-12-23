import path from "node:path";
import { z } from "zod";

export const PUSH_QUEUE_PLUGIN_ID = "concurrency-limit";
export const PUSH_QUEUE_POLL_MS = 2_000;
export const PUSH_QUEUE_RENEW_MS = 10_000;
export const PUSH_QUEUE_MAX_WAIT_MS = 60 * 60 * 1000;
export const PUSH_QUEUE_MAX_FAILURES = 5;

export const pushSlotClaimSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("granted") }),
  z.object({
    status: z.literal("waiting"),
    ahead: z.number().int().nonnegative(),
    running: z.array(z.string()),
  }),
]);
export type PushSlotClaim = z.infer<typeof pushSlotClaimSchema>;

export interface PushQueueClient {
  claim(args: { holding: boolean }): Promise<PushSlotClaim | null>;
  release(): Promise<void>;
  sleep(milliseconds: number, signal?: AbortSignal): Promise<void>;
  now(): number;
}

export interface QueuedPush {
  args: string[];
  subcommandArgs: readonly string[];
  repositoryCwd: string;
  queue: PushQueueClient;
  run(): Promise<number>;
  readGit(args: string[], cwd: string): string | null;
  readPushPreview(args: string[]): string | null;
  isExecutable(target: string): boolean;
  stderr(message: string): void;
}

function runsPrePushHook(push: QueuedPush): boolean {
  if (push.subcommandArgs.includes("--no-verify")) return false;
  const hook = push.readGit(
    ["rev-parse", "--git-path", "hooks/pre-push"],
    push.repositoryCwd,
  );
  return (
    hook !== null && push.isExecutable(path.resolve(push.repositoryCwd, hook))
  );
}

function setsUpstream(subcommandArgs: readonly string[]): boolean {
  return subcommandArgs.some(
    (arg) => arg === "--set-upstream" || /^-[a-zA-Z]*u/.test(arg),
  );
}

export function pushPreviewArgs(
  args: readonly string[],
  subcommandArgs: readonly string[],
): string[] {
  const prefix = args.slice(0, args.length - subcommandArgs.length);
  return [
    ...prefix,
    "--dry-run",
    "--porcelain",
    "--no-verify",
    ...subcommandArgs.filter((arg) => arg !== "-q" && arg !== "--quiet"),
  ];
}

export function isUpToDatePreview(preview: string | null): boolean {
  if (preview === null) return false;
  const refs = preview.split("\n").filter((line) => line.includes("\t"));
  return refs.length > 0 && refs.every((line) => line.startsWith("=\t"));
}

function describeWait(
  claim: Extract<PushSlotClaim, { status: "waiting" }>,
): string {
  const running =
    claim.running.length === 0
      ? "another push"
      : claim.running.map((title) => `"${title}"`).join(", ");
  const ahead = claim.ahead === 0 ? "" : ` ${claim.ahead} more ahead in line.`;
  return `pult: this machine is at its push limit; waiting for ${running} to finish.${ahead} The push starts by itself, do not run it again.`;
}

async function waitForSlot(
  push: QueuedPush,
): Promise<"granted" | "waited" | "unqueued"> {
  const startedAt = push.queue.now();
  let lastMessage: string | null = null;
  let failures = 0;
  for (;;) {
    let claim: PushSlotClaim | null;
    try {
      claim = await push.queue.claim({ holding: false });
    } catch {
      failures += 1;
      if (failures >= PUSH_QUEUE_MAX_FAILURES) {
        push.stderr("pult: the push queue is unreachable; pushing now.");
        return "unqueued";
      }
      await push.queue.sleep(PUSH_QUEUE_POLL_MS);
      continue;
    }
    if (claim === null) return "unqueued";
    failures = 0;
    if (claim.status === "granted") {
      return lastMessage === null ? "granted" : "waited";
    }
    if (push.queue.now() - startedAt >= PUSH_QUEUE_MAX_WAIT_MS) {
      push.stderr("pult: waited an hour for the push queue; pushing now.");
      await push.queue.release().catch(() => {});
      return "unqueued";
    }
    if (lastMessage === null || claim.running.length > 0) {
      const message = describeWait(claim);
      if (message !== lastMessage) push.stderr(message);
      lastMessage = message;
    }
    await push.queue.sleep(PUSH_QUEUE_POLL_MS);
  }
}

async function renewSlot(
  queue: PushQueueClient,
  signal: AbortSignal,
): Promise<void> {
  while (!signal.aborted) {
    await queue.sleep(PUSH_QUEUE_RENEW_MS, signal);
    if (signal.aborted) return;
    await queue.claim({ holding: true }).catch(() => {});
  }
}

export async function runQueuedPush(push: QueuedPush): Promise<number> {
  if (!runsPrePushHook(push)) return push.run();
  const slot = await waitForSlot(push);
  if (slot === "unqueued") return push.run();
  const finished = new AbortController();
  const renewal = renewSlot(push.queue, finished.signal);
  try {
    if (
      slot === "waited" &&
      !setsUpstream(push.subcommandArgs) &&
      isUpToDatePreview(
        push.readPushPreview(pushPreviewArgs(push.args, push.subcommandArgs)),
      )
    ) {
      push.stderr(
        "pult: the remote already has these commits; skipped the pre-push hook.",
      );
      return 0;
    }
    return await push.run();
  } finally {
    finished.abort();
    await renewal;
    await push.queue.release().catch(() => {});
  }
}
