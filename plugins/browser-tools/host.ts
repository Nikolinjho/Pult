import {
  experimental_defineHostEntry,
  type ExperimentalHostRpcContext,
  type ExperimentalHostWorkerLease,
} from "@pult/plugin-sdk/host";
import { hostContract } from "./contracts.js";
import {
  BrowserToolsError,
  createRuntime,
  type RuntimeSession,
} from "./runtime.js";

export function createHostEntry(factory = createRuntime) {
  interface Session {
    runtime: Promise<RuntimeSession>;
    abort: AbortController;
    lease: ExperimentalHostWorkerLease;
    expiresAt: number;
    timer: NodeJS.Timeout;
  }
  const sessions = new Map<string, Session>();
  const closed = new Map<string, Promise<void>>();

  function close(sessionId: string): Promise<void> {
    const existing = closed.get(sessionId);
    if (existing) return existing;
    const session = sessions.get(sessionId);
    sessions.delete(sessionId);
    const closing = Promise.resolve()
      .then(async () => {
        if (!session) return;
        try {
          const runtime = await session.runtime.catch(() => null);
          await runtime?.close();
        } finally {
          await session.lease.dispose();
        }
      })
      .catch(() => {
        throw new BrowserToolsError("Browser connection cleanup failed");
      });
    closed.set(sessionId, closing);
    if (session) {
      clearTimeout(session.timer);
      session.abort.abort();
    }
    if (closed.size > 1024) closed.delete(closed.keys().next().value!);
    return closing;
  }

  async function use<T>(
    sessionId: string,
    context: ExperimentalHostRpcContext,
    operation: (runtime: RuntimeSession, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const session = sessions.get(sessionId);
    if (!session || Date.now() >= session.expiresAt) {
      if (session) await close(sessionId).catch(() => {});
      throw new BrowserToolsError(
        "Browser session closed or expired; take a fresh snapshot",
      );
    }
    const signal = AbortSignal.any([
      context.signal,
      context.lifecycle.signal,
      session.abort.signal,
    ]);
    let abort!: () => void;
    const cancelled = new Promise<never>((_resolve, reject) => {
      abort = () => {
        void close(sessionId).catch(() => {});
        reject(
          new BrowserToolsError(
            "Browser operation cancelled; take a fresh snapshot",
          ),
        );
      };
      signal.addEventListener("abort", abort, { once: true });
    });
    try {
      if (signal.aborted)
        throw new BrowserToolsError(
          "Browser operation cancelled; take a fresh snapshot",
        );
      return await Promise.race([
        session.runtime.then((runtime) => {
          if (signal.aborted)
            throw new BrowserToolsError(
              "Browser operation cancelled; take a fresh snapshot",
            );
          return operation(runtime, signal);
        }),
        cancelled,
      ]);
    } catch (error) {
      const cancelled = signal.aborted;
      await close(sessionId).catch(() => {});
      if (cancelled)
        throw new BrowserToolsError(
          "Browser operation cancelled; take a fresh snapshot",
        );
      if (error instanceof BrowserToolsError) throw error;
      throw new BrowserToolsError(
        "Browser operation failed; take a fresh snapshot",
      );
    } finally {
      signal.removeEventListener("abort", abort);
    }
  }

  return experimental_defineHostEntry({
    contract: hostContract,
    handlers: {
      async open(input, context) {
        if (context.signal.aborted || context.lifecycle.signal.aborted)
          throw new BrowserToolsError("Browser operation cancelled");
        if (input.expiresAt <= Date.now())
          throw new BrowserToolsError(
            "Browser session expired; take a fresh snapshot",
          );
        if (sessions.has(input.sessionId))
          throw new BrowserToolsError("Browser session already open");
        if (closed.has(input.sessionId))
          throw new BrowserToolsError("Browser session already closed");
        if (sessions.size >= 32)
          throw new BrowserToolsError("Host browser session limit reached");
        const abort = new AbortController();
        const timer = setTimeout(
          () => {
            void close(input.sessionId).catch(() => {});
          },
          Math.min(input.expiresAt - Date.now(), 2_147_483_647),
        );
        timer.unref();
        const session: Session = {
          runtime: Promise.resolve().then(() =>
            factory({
              target: input.target,
              wsEndpoint: input.wsEndpoint,
              tempDir: context.experimental_paths.tempDir,
              signal: AbortSignal.any([abort.signal, context.lifecycle.signal]),
            }),
          ),
          abort,
          lease: context.experimental_retainWorker(),
          expiresAt: input.expiresAt,
          timer,
        };
        sessions.set(input.sessionId, session);
        return use(input.sessionId, context, (runtime, signal) =>
          runtime.snapshot(input.depth, signal),
        );
      },
      snapshot(input, context) {
        return use(input.sessionId, context, (runtime, signal) =>
          runtime.snapshot(input.depth, signal),
        );
      },
      frames(input, context) {
        return use(input.sessionId, context, (runtime, signal) =>
          runtime.frames(input.snapshotId, signal),
        );
      },
      inspect(input, context) {
        return use(input.sessionId, context, (runtime, signal) =>
          runtime.inspect(input.snapshotId, input.ref, signal),
        );
      },
      click(input, context) {
        return use(input.sessionId, context, (runtime, signal) =>
          runtime.click(input.snapshotId, input.ref, signal),
        );
      },
      fill(input, context) {
        return use(input.sessionId, context, (runtime, signal) =>
          runtime.fill(input.snapshotId, input.ref, input.value, signal),
        );
      },
      errors(input, context) {
        return use(input.sessionId, context, (runtime, signal) =>
          runtime.errors(input.snapshotId, input.reload, signal),
        );
      },
      async close(input) {
        await close(input.sessionId);
        return { ok: true as const };
      },
    },
    async dispose() {
      for (const sessionId of sessions.keys())
        void close(sessionId).catch(() => {});
      await Promise.allSettled(closed.values());
    },
  });
}

export default createHostEntry();
