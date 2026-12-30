import { randomUUID } from "node:crypto";
import {
  PluginCliError,
  experimental_PluginRpcRefusal,
  type PultPluginApi,
  type PluginRpcHandlers,
} from "@pult/plugin-sdk";
import { z } from "zod";
import { createAutoCheck } from "./auto-check.js";
import {
  autoCheckContract,
  hostContract,
  rpcContract,
  targetSchema,
  type Snapshot,
  type Target,
} from "./contracts.js";
import { createBrowserToolsCli, type BrowserToolsRequest } from "./cli.js";

const leaseMs = 10 * 60_000;
const recordSchema = z
  .object({
    sessionId: z.string().uuid(),
    threadId: z.string(),
    target: targetSchema,
    leaseId: z.string(),
    expiresAt: z.number(),
    snapshotId: z.string().uuid().nullable(),
    closing: z.boolean(),
  })
  .strict();
type Session = z.infer<typeof recordSchema>;
const recordKey = (threadId: string, target: Target) =>
  JSON.stringify([
    threadId,
    target.hostId,
    target.instanceId,
    target.generation,
    target.tabId,
  ]);
const unavailable = () =>
  new Error(
    "Browser snapshot is unavailable or obsolete. Run browser_tabs and browser_snapshot again.",
  );
function safeError(error: unknown): Error {
  const message =
    error instanceof Error ? error.message : "Browser operation failed";
  return new Error(
    "Browser operation failed: " +
      message
        .replace(/(?:https?|wss?):\/\/[^\s<>"']+/giu, "[private endpoint]")
        .replace(
          /(?:token|authorization|secret)=[^\s&]+/giu,
          "credential=[redacted]",
        )
        .slice(0, 1000) +
      ". Run browser_tabs and browser_snapshot again.",
  );
}
function boundedJson(value: unknown): string {
  const json = JSON.stringify(value);
  if (Buffer.byteLength(json, "utf8") > 500_000)
    throw new Error(
      "Browser output exceeds the limit. Request a shallower snapshot or fewer tabs.",
    );
  return json;
}

export default async function browserToolsPlugin(pult: PultPluginApi) {
  const desktop = () => pult.sdk.experimental_desktopBrowsers;
  const host = pult.hosts.experimental_client({ contract: hostContract });
  const database = pult.storage.database();
  pult.storage.migrate(database, [
    "CREATE TABLE browser_tools_sessions (session_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, target_key TEXT NOT NULL, snapshot_id TEXT, record TEXT NOT NULL, UNIQUE(thread_id, target_key))",
    "CREATE UNIQUE INDEX browser_tools_snapshot ON browser_tools_sessions(snapshot_id) WHERE snapshot_id IS NOT NULL",
  ]);
  const records = new Map<string, Session>();
  const queues = new Map<string, Promise<unknown>>();
  const subscriptions = new Map<string, { dispose(): void }>();
  const closing = new Map<string, Promise<boolean>>();
  const lifecycle = new AbortController();
  const threadSignals = new Map<string, AbortController>();
  const save = (record: Session) =>
    database
      .prepare(
        "INSERT INTO browser_tools_sessions (session_id, thread_id, target_key, snapshot_id, record) VALUES (?, ?, ?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET snapshot_id = excluded.snapshot_id, record = excluded.record",
      )
      .run(
        record.sessionId,
        record.threadId,
        recordKey(record.threadId, record.target),
        record.snapshotId,
        JSON.stringify(record),
      );
  const scope = (record: Session) => ({
    hostId: record.target.hostId,
    instanceId: record.target.instanceId,
    generation: record.target.generation,
    threadId: record.threadId,
  });
  function serialize<T>(key: string, action: () => Promise<T>): Promise<T> {
    const previous = queues.get(key) ?? Promise.resolve();
    const work = previous.catch(() => {}).then(action);
    queues.set(key, work);
    const remove = () => {
      if (queues.get(key) === work) queues.delete(key);
    };
    void work.then(remove, remove);
    return work;
  }
  function signalFor(threadId: string, signal?: AbortSignal): AbortSignal {
    let thread = threadSignals.get(threadId);
    if (!thread) {
      thread = new AbortController();
      threadSignals.set(threadId, thread);
    }
    return AbortSignal.any([
      lifecycle.signal,
      thread.signal,
      ...(signal ? [signal] : []),
    ]);
  }
  async function close(record: Session): Promise<boolean> {
    if (records.get(recordKey(record.threadId, record.target)) !== record)
      return true;
    record.closing = true;
    record.snapshotId = null;
    save(record);
    subscriptions.get(record.sessionId)?.dispose();
    subscriptions.delete(record.sessionId);
    let failed = false;
    try {
      await host.call(
        "close",
        { sessionId: record.sessionId },
        { hostId: record.target.hostId, signal: AbortSignal.timeout(10_000) },
      );
    } catch {
      failed = true;
    }
    try {
      await desktop().releaseControl({
        ...scope(record),
        leaseId: record.leaseId,
      });
    } catch {}
    try {
      const { instances } = await desktop().listInstances({
        hostId: record.target.hostId,
      });
      if (
        instances.some(
          (instance) =>
            instance.instanceId === record.target.instanceId &&
            instance.generation === record.target.generation,
        )
      ) {
        const { tabs } = await desktop().listTabs(scope(record));
        if (tabs.some((tab) => tab.control?.leaseId === record.leaseId))
          failed = true;
      }
    } catch {
      failed = true;
    }
    if (failed) {
      pult.log.warn(
        "Browser Tools cleanup is pending; the native host must reconnect.",
      );
      return false;
    }
    database
      .prepare("DELETE FROM browser_tools_sessions WHERE session_id = ?")
      .run(record.sessionId);
    records.delete(recordKey(record.threadId, record.target));
    return true;
  }
  function scheduleClose(record: Session) {
    const existing = closing.get(record.sessionId);
    if (existing) return existing;
    record.closing = true;
    record.snapshotId = null;
    save(record);
    const work = serialize(recordKey(record.threadId, record.target), () =>
      close(record),
    );
    closing.set(record.sessionId, work);
    const remove = () => {
      if (closing.get(record.sessionId) === work)
        closing.delete(record.sessionId);
    };
    void work.then(remove, remove);
    return work;
  }
  async function validate(threadId: string, target: Target, leaseId?: string) {
    const { instances } = await desktop().listInstances({
      hostId: target.hostId,
    });
    if (
      !instances.some(
        (instance) =>
          instance.instanceId === target.instanceId &&
          instance.generation === target.generation,
      )
    )
      throw unavailable();
    const { tabs } = await desktop().listTabs({
      hostId: target.hostId,
      instanceId: target.instanceId,
      generation: target.generation,
      threadId,
    });
    const tab = tabs.find(
      (candidate) =>
        candidate.tabId === target.tabId && candidate.threadId === threadId,
    );
    if (
      !tab ||
      (leaseId !== undefined &&
        (tab.control?.leaseId !== leaseId ||
          tab.control.expiresAt <= Date.now()))
    )
      throw unavailable();
    return tab;
  }
  function renew(record: Session, snapshotId: string) {
    if (record.closing || record.expiresAt <= Date.now()) throw unavailable();
    record.snapshotId = snapshotId;
    save(record);
  }
  function accept(record: Session, result: Snapshot) {
    if (
      recordKey(record.threadId, result.target) !==
      recordKey(record.threadId, record.target)
    )
      throw unavailable();
    renew(record, result.snapshotId);
    return result;
  }
  function subscribe(record: Session) {
    const subscription = desktop().subscribe({
      ...scope(record),
      onChange({ tabs }) {
        const tab = tabs.find(
          (candidate) =>
            candidate.tabId === record.target.tabId &&
            candidate.threadId === record.threadId,
        );
        if (!tab || tab.control?.leaseId !== record.leaseId)
          void scheduleClose(record).catch(() => {});
      },
      onError() {
        void scheduleClose(record).catch(() => {});
      },
    });
    subscriptions.set(record.sessionId, subscription);
  }
  async function snapshot(
    input: z.output<typeof rpcContract.snapshot.input>,
    signal: AbortSignal,
  ) {
    const key = recordKey(input.threadId, input.target);
    return serialize(key, async () => {
      signal.throwIfAborted();
      let record = records.get(key);
      if (record && (record.closing || record.expiresAt <= Date.now())) {
        await close(record);
        record = undefined;
      }
      try {
        await validate(input.threadId, input.target, record?.leaseId);
        signal.throwIfAborted();
        if (record) {
          const result = await host.call(
            "snapshot",
            { sessionId: record.sessionId, depth: input.depth },
            { hostId: input.target.hostId, signal },
          );
          signal.throwIfAborted();
          return accept(record, result);
        }
        if (records.has(key))
          throw new Error(
            "Browser cleanup is pending. Reconnect the native host and retry browser_snapshot.",
          );
        const started = Date.now();
        const lease = await desktop().acquireControl({
          hostId: input.target.hostId,
          instanceId: input.target.instanceId,
          generation: input.target.generation,
          threadId: input.threadId,
          tabIds: [input.target.tabId],
          controllerLabel: "Browser Tools",
          ttlMs: leaseMs,
        });
        record = {
          sessionId: randomUUID(),
          threadId: input.threadId,
          target: input.target,
          leaseId: lease.leaseId,
          expiresAt: Math.min(started + leaseMs, lease.expiresAt),
          snapshotId: null,
          closing: false,
        };
        records.set(key, record);
        save(record);
        signal.throwIfAborted();
        const connection = await desktop().openConnection({
          ...scope(record),
          leaseId: record.leaseId,
        });
        if (connection.hostId !== input.target.hostId)
          throw new Error(
            "Browser connection belongs to a different native host",
          );
        record.expiresAt = Math.min(record.expiresAt, connection.expiresAt);
        save(record);
        if (record.expiresAt <= Date.now()) throw unavailable();
        const result = await host.call(
          "open",
          {
            sessionId: record.sessionId,
            target: input.target,
            wsEndpoint: connection.wsEndpoint,
            expiresAt: record.expiresAt,
            depth: input.depth,
          },
          { hostId: input.target.hostId, signal },
        );
        signal.throwIfAborted();
        const output = accept(record, result);
        subscribe(record);
        return output;
      } catch (error) {
        if (record) await close(record);
        throw safeError(error);
      }
    });
  }
  function owned(threadId: string, snapshotId: string): Session {
    const row = database
      .prepare(
        "SELECT record FROM browser_tools_sessions WHERE thread_id = ? AND snapshot_id = ?",
      )
      .get(threadId, snapshotId);
    const parsed = z.object({ record: z.string() }).safeParse(row);
    if (!parsed.success) throw unavailable();
    const record = recordSchema.parse(JSON.parse(parsed.data.record));
    const active = records.get(recordKey(threadId, record.target));
    if (!active || active.closing || active.snapshotId !== snapshotId)
      throw unavailable();
    return active;
  }
  async function withOwned<T>(
    threadId: string,
    snapshotId: string,
    signal: AbortSignal,
    action: (record: Session) => Promise<T>,
  ): Promise<T> {
    const initial = owned(threadId, snapshotId);
    return serialize(recordKey(threadId, initial.target), async () => {
      const record = owned(threadId, snapshotId);
      try {
        signal.throwIfAborted();
        if (record.expiresAt <= Date.now()) throw unavailable();
        await validate(threadId, record.target, record.leaseId);
        signal.throwIfAborted();
        const result = await action(record);
        signal.throwIfAborted();
        return result;
      } catch (error) {
        if (!record.closing) await close(record);
        throw safeError(error);
      }
    });
  }
  function handlers(
    signal?: AbortSignal,
  ): PluginRpcHandlers<typeof rpcContract> {
    return {
      async tabs({ threadId, hostId }) {
        const callSignal = signalFor(threadId, signal);
        callSignal.throwIfAborted();
        if (hostId === undefined) {
          const thread = await pult.sdk.threads.get({ threadId });
          if (!thread.environmentId)
            throw new Error(
              "Thread has no environment host. Pass an explicit hostId to browser_tabs.",
            );
          hostId = (
            await pult.sdk.environments.get({
              environmentId: thread.environmentId,
            })
          ).hostId;
        }
        const { instances } = await desktop().listInstances({ hostId });
        const tabs: z.output<typeof rpcContract.tabs.output>["tabs"] = [];
        for (const instance of instances) {
          callSignal.throwIfAborted();
          const result = await desktop().listTabs({
            hostId,
            instanceId: instance.instanceId,
            generation: instance.generation,
            threadId,
          });
          for (const tab of result.tabs) {
            if (tab.threadId !== threadId) continue;
            tabs.push({
              target: {
                hostId,
                instanceId: instance.instanceId,
                generation: instance.generation,
                tabId: tab.tabId,
              },
              url: tab.url.slice(0, 4000),
              title: tab.title.slice(0, 500),
              controlled: tab.control !== null,
            });
            if (tabs.length === 256) return { tabs };
          }
        }
        return { tabs };
      },
      snapshot: (input) => snapshot(input, signalFor(input.threadId, signal)),
      frames: (input) =>
        withOwned(
          input.threadId,
          input.snapshotId,
          signalFor(input.threadId, signal),
          (record) =>
            host.call(
              "frames",
              { sessionId: record.sessionId, snapshotId: input.snapshotId },
              {
                hostId: record.target.hostId,
                signal: signalFor(input.threadId, signal),
              },
            ),
        ),
      inspect: (input) =>
        withOwned(
          input.threadId,
          input.snapshotId,
          signalFor(input.threadId, signal),
          (record) =>
            host.call(
              "inspect",
              {
                sessionId: record.sessionId,
                snapshotId: input.snapshotId,
                ref: input.ref,
              },
              {
                hostId: record.target.hostId,
                signal: signalFor(input.threadId, signal),
              },
            ),
        ),
      click: (input) =>
        withOwned(
          input.threadId,
          input.snapshotId,
          signalFor(input.threadId, signal),
          async (record) =>
            accept(
              record,
              await host.call(
                "click",
                {
                  sessionId: record.sessionId,
                  snapshotId: input.snapshotId,
                  ref: input.ref,
                },
                {
                  hostId: record.target.hostId,
                  signal: signalFor(input.threadId, signal),
                },
              ),
            ),
        ),
      fill: (input) =>
        withOwned(
          input.threadId,
          input.snapshotId,
          signalFor(input.threadId, signal),
          async (record) =>
            accept(
              record,
              await host.call(
                "fill",
                {
                  sessionId: record.sessionId,
                  snapshotId: input.snapshotId,
                  ref: input.ref,
                  value: input.value,
                },
                {
                  hostId: record.target.hostId,
                  signal: signalFor(input.threadId, signal),
                },
              ),
            ),
        ),
      errors: (input) =>
        withOwned(
          input.threadId,
          input.snapshotId,
          signalFor(input.threadId, signal),
          async (record) => {
            const result = await host.call(
              "errors",
              {
                sessionId: record.sessionId,
                snapshotId: input.snapshotId,
                reload: input.reload,
              },
              {
                hostId: record.target.hostId,
                signal: signalFor(input.threadId, signal),
              },
            );
            renew(record, result.snapshotId);
            return result;
          },
        ),
      release: (input) =>
        withOwned(
          input.threadId,
          input.snapshotId,
          signalFor(input.threadId, signal),
          async (record) => {
            if (!(await close(record)))
              throw new Error(
                "Browser cleanup is pending. Reconnect the native host; cleanup will retry automatically.",
              );
            return { ok: true as const };
          },
        ),
    };
  }
  async function dispatch(request: BrowserToolsRequest, signal?: AbortSignal) {
    const h = handlers(signal);
    switch (request.method) {
      case "tabs":
        return h.tabs(rpcContract.tabs.input.parse(request.input));
      case "snapshot":
        return h.snapshot(rpcContract.snapshot.input.parse(request.input));
      case "frames":
        return h.frames(rpcContract.frames.input.parse(request.input));
      case "inspect":
        return h.inspect(rpcContract.inspect.input.parse(request.input));
      case "click":
        return h.click(rpcContract.click.input.parse(request.input));
      case "fill":
        return h.fill(rpcContract.fill.input.parse(request.input));
      case "errors":
        return h.errors(rpcContract.errors.input.parse(request.input));
      case "release":
        return h.release(rpcContract.release.input.parse(request.input));
    }
  }
  const autoCheck = await createAutoCheck(pult);
  pult.rpc.register(
    { ...rpcContract, ...autoCheckContract },
    {
      ...handlers(),
      autoCheckGet: ({ projectId }) => autoCheck.get(projectId),
      autoCheckList: () => autoCheck.list(),
      autoCheckSet: (input) => autoCheck.set(input),
    },
  );
  const descriptions = {
    tabs: "List only this thread's built-in Pult browser tabs. Copy an exact returned target into browser_snapshot. hostId defaults to the thread environment's host.",
    snapshot:
      "Read the selected Pult tab's semantic tree and frames. Supply an exact target from browser_tabs. Returns a new snapshotId and element refs; older snapshots become invalid.",
    frames:
      "List frames of the current snapshot, including cross-origin frames.",
    inspect:
      "Inspect the current snapshot's element ref: role, text, safe attributes and bounds.",
    click:
      "Click the current snapshot's element ref and return a fresh snapshot. Use its new snapshotId for subsequent actions.",
    fill: "Fill the current snapshot's editable element ref and return a fresh snapshot. Use its new snapshotId for subsequent actions.",
    errors:
      "Read the page's console errors, uncaught exceptions and failed requests. Failed requests from before browser_snapshot connected appear only as console errors or not at all. Set reload to true to collect every error from page load. A reload discards unsaved page state and can submit a form again: do not reload the result page of a form. A reload returns a new snapshotId.",
    release:
      "Release this browser connection and control lease while preserving the user's tab.",
  };
  const names: string[] = [];
  function register<S extends z.ZodType>(
    method: keyof typeof descriptions,
    parameters: S,
    execute: (
      input: z.output<S>,
      threadId: string,
      signal: AbortSignal,
    ) => unknown | Promise<unknown>,
  ) {
    const name = `browser_${method}`;
    names.push(name);
    pult.agents.registerTool({
      name,
      description: descriptions[method],
      parameters,
      async execute(input, context) {
        try {
          return boundedJson(
            await execute(input, context.threadId, context.signal),
          );
        } catch (error) {
          return {
            content: [
              { type: "text" as const, text: safeError(error).message },
            ],
            isError: true,
          };
        }
      },
    });
  }
  register(
    "tabs",
    rpcContract.tabs.input.omit({ threadId: true }),
    (input, threadId, signal) => handlers(signal).tabs({ ...input, threadId }),
  );
  register(
    "snapshot",
    rpcContract.snapshot.input.omit({ threadId: true }),
    (input, threadId, signal) =>
      handlers(signal).snapshot({ ...input, threadId }),
  );
  register(
    "frames",
    rpcContract.frames.input.omit({ threadId: true }),
    (input, threadId, signal) =>
      handlers(signal).frames({ ...input, threadId }),
  );
  register(
    "inspect",
    rpcContract.inspect.input.omit({ threadId: true }),
    (input, threadId, signal) =>
      handlers(signal).inspect({ ...input, threadId }),
  );
  register(
    "click",
    rpcContract.click.input.omit({ threadId: true }),
    (input, threadId, signal) => handlers(signal).click({ ...input, threadId }),
  );
  register(
    "fill",
    rpcContract.fill.input.omit({ threadId: true }),
    (input, threadId, signal) => handlers(signal).fill({ ...input, threadId }),
  );
  register(
    "errors",
    rpcContract.errors.input.omit({ threadId: true }),
    (input, threadId, signal) =>
      handlers(signal).errors({ ...input, threadId }),
  );
  register(
    "release",
    rpcContract.release.input.omit({ threadId: true }),
    (input, threadId, signal) =>
      handlers(signal).release({ ...input, threadId }),
  );
  pult.agents.configure((context) => {
    const instructions = autoCheck.instructions(context);
    return {
      tools: names,
      skills: ["browser-tools"],
      ...(instructions === undefined ? {} : { instructions }),
    };
  });
  pult.cli.register(
    createBrowserToolsCli({
      async execute(request, context) {
        try {
          return {
            exitCode: 0,
            stdout: boundedJson(await dispatch(request, context.signal)),
          };
        } catch (error) {
          throw new PluginCliError(safeError(error).message, {
            code: "browser_unavailable",
            hint: "Run pult browser-tools tabs, then capture a new snapshot of the exact target.",
          });
        }
      },
      async autoCheck(request) {
        try {
          const result =
            request.action === "status"
              ? await autoCheck.get(request.projectId)
              : await autoCheck.set({
                  projectId: request.projectId,
                  enabled: request.action === "on",
                  ...(request.url === undefined ? {} : { url: request.url }),
                });
          return { exitCode: 0, stdout: JSON.stringify(result) };
        } catch (error) {
          if (error instanceof experimental_PluginRpcRefusal)
            throw new PluginCliError(error.message, {
              code:
                error.code === "not_found"
                  ? "project_not_found"
                  : "invalid_url",
            });
          throw error;
        }
      },
    }),
  );
  const staleRows = database
    .prepare("SELECT record FROM browser_tools_sessions")
    .all();
  for (const row of staleRows) {
    const stored = z.object({ record: z.string() }).parse(row);
    const record = recordSchema.parse(JSON.parse(stored.record));
    record.closing = true;
    record.snapshotId = null;
    records.set(recordKey(record.threadId, record.target), record);
    save(record);
  }
  pult.events.on("experimental_thread.settled", async ({ thread }) => {
    threadSignals.get(thread.id)?.abort();
    threadSignals.delete(thread.id);
    const prefix = JSON.stringify([thread.id]).slice(0, -1) + ",";
    const pending = [...queues.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([, work]) => work);
    await Promise.allSettled(pending);
    await Promise.allSettled(
      [...records.values()]
        .filter((record) => record.threadId === thread.id)
        .map(scheduleClose),
    );
  });
  host.experimental_onWorkerExit(async ({ hostId }) => {
    await Promise.allSettled(
      [...records.values()]
        .filter((record) => record.target.hostId === hostId)
        .map(scheduleClose),
    );
  });
  const timer = setInterval(() => {
    for (const record of records.values())
      if (record.closing || record.expiresAt <= Date.now())
        void scheduleClose(record).catch(() => {});
  }, 1000);
  timer.unref();
  pult.onDispose(async () => {
    lifecycle.abort();
    clearInterval(timer);
    await Promise.allSettled([...queues.values()]);
    await Promise.allSettled([...records.values()].map(scheduleClose));
  });
}
