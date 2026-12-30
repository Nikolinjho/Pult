import { randomUUID } from "node:crypto";
import type { Frame, Locator } from "playwright-core";
import { z } from "zod";
import {
  depthSchema,
  inspectionSchema,
  pageErrorsSchema,
  snapshotSchema,
  targetSchema,
  type FrameInfo,
  type Inspection,
  type PageErrors,
  type Snapshot,
  type Target,
} from "./contracts.js";
import { cleanUrl, createPageErrorLog } from "./page-errors.js";
import { loadChromium } from "./playwright.js";

export class BrowserToolsError extends Error {}

interface AriaNode {
  role: string;
  name?: string;
  text?: string;
  ref?: string;
  children?: Array<AriaNode | string>;
  checked?: boolean | "mixed";
  disabled?: boolean;
  expanded?: boolean;
  active?: boolean;
  invalid?: boolean | "grammar" | "spelling";
  level?: number;
  pressed?: boolean | "mixed";
  selected?: boolean;
  ariaHidden?: boolean;
  cursor?: string;
  url?: string;
  placeholder?: string;
}

const ariaNodeSchema: z.ZodType<AriaNode> = z.object({
  role: z.string(),
  name: z.string().optional(),
  text: z.string().optional(),
  ref: z.string().optional(),
  children: z
    .array(z.union([z.string(), z.lazy(() => ariaNodeSchema)]))
    .optional(),
  checked: z.union([z.boolean(), z.literal("mixed")]).optional(),
  disabled: z.boolean().optional(),
  expanded: z.boolean().optional(),
  active: z.boolean().optional(),
  invalid: z
    .union([z.boolean(), z.literal("grammar"), z.literal("spelling")])
    .optional(),
  level: z.number().optional(),
  pressed: z.union([z.boolean(), z.literal("mixed")]).optional(),
  selected: z.boolean().optional(),
  ariaHidden: z.boolean().optional(),
  cursor: z.string().optional(),
  url: z.string().optional(),
  placeholder: z.string().optional(),
});

export interface RuntimeSession {
  snapshot(depth: number, signal: AbortSignal): Promise<Snapshot>;
  frames(
    snapshotId: string,
    signal: AbortSignal,
  ): Promise<{ snapshotId: string; frames: FrameInfo[] }>;
  inspect(
    snapshotId: string,
    ref: string,
    signal: AbortSignal,
  ): Promise<Inspection>;
  click(
    snapshotId: string,
    ref: string,
    signal: AbortSignal,
  ): Promise<Snapshot>;
  fill(
    snapshotId: string,
    ref: string,
    value: string,
    signal: AbortSignal,
  ): Promise<Snapshot>;
  errors(
    snapshotId: string,
    reload: boolean,
    signal: AbortSignal,
  ): Promise<PageErrors>;
  close(): Promise<void>;
}

export async function createRuntime(args: {
  target: Target;
  wsEndpoint: string;
  tempDir: string;
  signal: AbortSignal;
}): Promise<RuntimeSession> {
  const target = targetSchema.parse(args.target);
  let endpoint: URL;
  try {
    endpoint = new URL(args.wsEndpoint);
  } catch {
    throw new BrowserToolsError(
      "Browser connection requires a private Pult endpoint",
    );
  }
  if (
    endpoint.protocol !== "ws:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname)
  )
    throw new BrowserToolsError(
      "Browser connection requires a private Pult endpoint",
    );
  if (args.signal.aborted)
    throw new BrowserToolsError("Browser operation cancelled");
  const chromium = await loadChromium(import.meta.url, args.tempDir).catch(
    () => {
      throw new BrowserToolsError(
        "Browser connection failed; reconnect to the Pult tab",
      );
    },
  );
  if (args.signal.aborted)
    throw new BrowserToolsError("Browser operation cancelled");
  const connecting = chromium.connectOverCDP(args.wsEndpoint, {
    noDefaults: true,
    timeout: 15_000,
  });
  let disconnecting: Promise<void> | null = null;
  const disconnect = (): Promise<void> => {
    disconnecting ??= connecting
      .then((browser) => browser.close())
      .catch(() => {
        throw new BrowserToolsError("Browser connection cleanup failed");
      });
    return disconnecting;
  };
  let rejectStartup!: (error: Error) => void;
  const cancelled = new Promise<never>((_resolve, reject) => {
    rejectStartup = reject;
  });
  const abortStartup = () => {
    rejectStartup(new BrowserToolsError("Browser operation cancelled"));
    void disconnect().catch(() => {});
  };
  args.signal.addEventListener("abort", abortStartup, { once: true });
  const browser = await Promise.race([connecting, cancelled])
    .catch((error: unknown) => {
      if (error instanceof BrowserToolsError) throw error;
      throw new BrowserToolsError(
        "Browser connection failed; reconnect to the Pult tab",
      );
    })
    .finally(() => args.signal.removeEventListener("abort", abortStartup));
  const pages = browser.contexts().flatMap((context) => context.pages());
  if (pages.length !== 1) {
    await disconnect().catch(() => {});
    throw new BrowserToolsError(
      "Browser connection must expose exactly one leased page",
    );
  }
  const page = pages[0]!;
  const errorLog = createPageErrorLog(page);
  let current: Snapshot | null = null;
  let references = new Set<string>();
  let ariaByRef = new Map<string, string>();
  let revision = 0;
  let depth = 12;
  let closed = false;
  let closing: Promise<void> | null = null;
  let queue = Promise.resolve();
  const stopped = new AbortController();
  const frameIds = new WeakMap<Frame, string>();
  let nextFrameId = 0;
  const invalidate = () => {
    current = null;
    references = new Set();
    ariaByRef = new Map();
    revision++;
  };
  const disconnected = () => {
    closed = true;
    invalidate();
    stopped.abort();
  };
  const abortSession = () => {
    void close().catch(() => {});
  };
  const navigated = () => invalidate();
  page.on("framenavigated", navigated);
  page.on("frameattached", navigated);
  page.on("framedetached", navigated);
  page.on("close", abortSession);
  browser.on("disconnected", disconnected);
  args.signal.addEventListener("abort", abortSession, { once: true });

  function close(): Promise<void> {
    if (closing) return closing;
    closing = disconnect();
    closed = true;
    invalidate();
    stopped.abort();
    args.signal.removeEventListener("abort", abortSession);
    errorLog.dispose();
    page.removeListener("framenavigated", navigated);
    page.removeListener("frameattached", navigated);
    page.removeListener("framedetached", navigated);
    page.removeListener("close", abortSession);
    browser.removeListener("disconnected", disconnected);
    return closing;
  }

  function run<T>(
    signal: AbortSignal,
    operation: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const result = queue.then(async () => {
      if (closed)
        throw new BrowserToolsError(
          "Browser session closed; reconnect to the Pult tab",
        );
      if (signal.aborted)
        throw new BrowserToolsError("Browser operation cancelled");
      const combined = AbortSignal.any([signal, stopped.signal]);
      let abort!: () => void;
      const cancelled = new Promise<never>((_resolve, reject) => {
        abort = () => {
          void close().catch(() => {});
          reject(
            new BrowserToolsError(
              "Browser operation cancelled; reconnect to the Pult tab",
            ),
          );
        };
        combined.addEventListener("abort", abort, { once: true });
      });
      try {
        return await Promise.race([operation(combined), cancelled]);
      } catch (error) {
        if (error instanceof BrowserToolsError) throw error;
        invalidate();
        throw new BrowserToolsError(
          "Browser operation failed; take a fresh snapshot or reconnect",
        );
      } finally {
        combined.removeEventListener("abort", abort);
      }
    });
    queue = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  function frameId(frame: Frame): string {
    const existing = frameIds.get(frame);
    if (existing) return existing;
    const id = `frame-${nextFrameId++}`;
    frameIds.set(frame, id);
    return id;
  }

  function frameTree(): { frames: FrameInfo[]; truncated: boolean } {
    const frames = page.frames();
    return {
      frames: frames.slice(0, 128).map((frame) => ({
        id: frameId(frame),
        parentId: frame.parentFrame() ? frameId(frame.parentFrame()!) : null,
        name: frame.name().slice(0, 500),
        url: frame.url().slice(0, 4000),
      })),
      truncated: frames.length > 128,
    };
  }

  async function passwordValues(): Promise<string[]> {
    const results = await Promise.all(
      page
        .frames()
        .map((frame) =>
          frame
            .locator('input[type="password" i]')
            .evaluateAll((inputs) =>
              inputs.map((input) =>
                input instanceof HTMLInputElement ? input.value : "",
              ),
            ),
        ),
    );
    return z.array(z.string()).parse(results.flat());
  }

  function secretValues(values: string[]): string[] {
    return [
      ...new Set(
        values
          .flatMap((value) => [
            value,
            value
              .replace(/[\u200b\u00ad]/g, "")
              .trim()
              .replace(/\s+/g, " "),
          ])
          .filter(Boolean),
      ),
    ];
  }

  async function reloadPage(signal: AbortSignal): Promise<void> {
    invalidate();
    errorLog.clear();
    try {
      await page.reload({ waitUntil: "load", timeout: 15_000, signal });
    } catch (error) {
      if (closed || signal.aborted) throw error;
      errorLog.record({
        kind: "request",
        text:
          error instanceof Error && error.name === "TimeoutError"
            ? "The page did not finish loading in 15 seconds"
            : "The page did not reload",
        url: page.url(),
        status: null,
      });
    }
    await page
      .waitForLoadState("networkidle", { timeout: 2_000, signal })
      .catch(() => {});
  }

  async function renderTree(
    nodes: AriaNode[],
    signal: AbortSignal,
    secrets: string[],
  ) {
    const lines: string[] = [];
    const elements = new Map<string, string>();
    let size = 0;
    let truncated = false;
    const hideText = (text: string) =>
      secrets.some((secret) => text.includes(secret)) ? "[redacted]" : text;
    const append = (line: string, ref?: string) => {
      const remaining = 60_000 - size - (lines.length ? 1 : 0);
      if (remaining <= 0) {
        truncated = true;
        return false;
      }
      if (line.length > remaining) truncated = true;
      const bounded = line.slice(0, remaining);
      size += bounded.length + (lines.length ? 1 : 0);
      lines.push(bounded);
      if (ref && line.length <= remaining)
        elements.set(ref, line.trim().slice(0, 4000));
      return !truncated;
    };
    const visit = async (
      node: AriaNode | string,
      level: number,
    ): Promise<void> => {
      if (truncated || signal.aborted || closed) return;
      const indent = "  ".repeat(level);
      if (typeof node === "string") {
        append(`${indent}- text: ${JSON.stringify(hideText(node))}`);
        return;
      }
      const hasValue =
        node.text !== undefined ||
        node.children?.some((child) => typeof child === "string");
      const password =
        hasValue && node.ref
          ? await page
              .getByRef(node.ref)
              .evaluate(
                (element) =>
                  element.tagName === "INPUT" &&
                  element.getAttribute("type")?.toLowerCase() === "password",
                undefined,
                { timeout: 15_000, signal },
              )
          : false;
      let key = node.role;
      if (node.name) key += ` ${JSON.stringify(node.name)}`;
      for (const state of [
        "checked",
        "disabled",
        "expanded",
        "active",
        "invalid",
        "level",
        "pressed",
        "selected",
        "ariaHidden",
      ] as const) {
        const value = node[state];
        const attribute = state === "ariaHidden" ? "aria-hidden" : state;
        if (value)
          key +=
            value === true ? ` [${attribute}]` : ` [${attribute}=${value}]`;
      }
      if (node.ref) key += ` [ref=${node.ref}]`;
      if (node.cursor) key += ` [cursor=${node.cursor}]`;
      const text =
        node.text === undefined
          ? undefined
          : password
            ? "[redacted]"
            : hideText(node.text);
      const children = (node.children ?? []).map((child) =>
        typeof child === "string"
          ? password
            ? "[redacted]"
            : hideText(child)
          : child,
      );
      const props = [
        ["url", node.url],
        ["placeholder", node.placeholder],
      ].filter((entry) => entry[1] !== undefined);
      const scalar = text !== undefined && !props.length;
      const suffix = scalar
        ? `: ${JSON.stringify(text)}`
        : props.length || children.length || text !== undefined
          ? ":"
          : "";
      if (!append(`${indent}- ${key}${suffix}`, node.ref)) return;
      for (const [name, value] of props)
        if (!append(`${indent}  - /${name}: ${JSON.stringify(value)}`)) return;
      if (!scalar && text !== undefined)
        if (!append(`${indent}  - text: ${JSON.stringify(text)}`)) return;
      for (const child of children) await visit(child, level + 1);
    };
    for (const node of nodes) await visit(node, 0);
    return { tree: lines.join("\n"), truncated, elements };
  }

  async function captureOnce(signal: AbortSignal): Promise<Snapshot | null> {
    if (closed || signal.aborted)
      throw new BrowserToolsError(
        "Browser operation cancelled; reconnect to the Pult tab",
      );
    invalidate();
    const capturedRevision = revision;
    const before = await passwordValues();
    const nodes = ariaNodeSchema.array().parse(
      await page.ariaSnapshotJSON({
        mode: "ai",
        depth,
        timeout: 15_000,
        signal,
      }),
    );
    const after = await passwordValues();
    const secrets = secretValues([...before, ...after]);
    const rendered = await renderTree(nodes, signal, secrets);
    const title = await page.title();
    const frames = frameTree();
    if (closed || signal.aborted)
      throw new BrowserToolsError(
        "Browser operation cancelled; reconnect to the Pult tab",
      );
    if (revision !== capturedRevision) return null;
    const snapshot = snapshotSchema.parse({
      snapshotId: randomUUID(),
      target,
      url: page.url().slice(0, 4000),
      title: title.slice(0, 500),
      tree: rendered.tree,
      frames: frames.frames,
      truncated: rendered.truncated || frames.truncated,
    });
    current = snapshot;
    ariaByRef = rendered.elements;
    references = new Set(ariaByRef.keys());
    return snapshot;
  }

  async function capture(signal: AbortSignal): Promise<Snapshot> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const snapshot = await captureOnce(signal);
      if (snapshot) return snapshot;
    }
    throw new BrowserToolsError(
      "Page changed during snapshot; take a fresh snapshot",
    );
  }

  function owned(snapshotId: string): Snapshot {
    if (!current || current.snapshotId !== snapshotId)
      throw new BrowserToolsError(
        "Snapshot expired or stale; take a fresh snapshot",
      );
    return current;
  }

  function locator(snapshotId: string, ref: string): Locator {
    owned(snapshotId);
    if (!references.has(ref))
      throw new BrowserToolsError(
        "Element reference is absent from the current snapshot; take a fresh snapshot",
      );
    return page.getByRef(ref);
  }

  await Promise.race([
    errorLog.restore().catch(() => {}),
    new Promise<void>((resolve) => {
      if (stopped.signal.aborted) resolve();
      else
        stopped.signal.addEventListener("abort", () => resolve(), {
          once: true,
        });
    }),
  ]);
  if (args.signal.aborted) {
    await close();
    throw new BrowserToolsError("Browser operation cancelled");
  }

  return {
    snapshot(requestedDepth, signal) {
      return run(signal, async (operationSignal) => {
        depth = depthSchema.parse(requestedDepth);
        return capture(operationSignal);
      });
    },
    frames(snapshotId, signal) {
      return run(signal, async () => ({
        snapshotId,
        frames: owned(snapshotId).frames,
      }));
    },
    inspect(snapshotId, ref, signal) {
      return run(signal, async (operationSignal) => {
        const element = locator(snapshotId, ref);
        const aria = ariaByRef.get(ref) ?? "";
        const revisionBefore = revision;
        const [dom, visible, enabled, editable, bounds] = await Promise.all([
          element.evaluate(
            (element) => {
              const attributes: Record<string, string> = {};
              for (const attribute of Array.from(element.attributes)) {
                if (Object.keys(attributes).length >= 32) break;
                if (
                  [
                    "id",
                    "name",
                    "type",
                    "role",
                    "placeholder",
                    "title",
                    "alt",
                    "href",
                    "src",
                    "disabled",
                    "readonly",
                    "required",
                    "checked",
                  ].includes(attribute.name) ||
                  attribute.name.startsWith("aria-")
                )
                  attributes[attribute.name.slice(0, 100)] =
                    attribute.value.slice(0, 2000);
              }
              return {
                tagName: element.tagName.toLowerCase().slice(0, 100),
                text: (element.textContent ?? "").slice(0, 4000),
                attributes,
              };
            },
            undefined,
            { timeout: 15_000, signal: operationSignal },
          ),
          element.isVisible(),
          element.isEnabled({ timeout: 15_000, signal: operationSignal }),
          element
            .isEditable({ timeout: 15_000, signal: operationSignal })
            .catch((error: unknown) => {
              if (
                error instanceof Error &&
                error.message.includes(
                  "Element is not an <input>, <textarea>, <select> or [contenteditable]",
                )
              )
                return false;
              throw error;
            }),
          element.boundingBox({ timeout: 15_000, signal: operationSignal }),
        ]);
        owned(snapshotId);
        if (revisionBefore !== revision)
          throw new BrowserToolsError(
            "Page changed during inspection; take a fresh snapshot",
          );
        return inspectionSchema.parse({
          snapshotId,
          ref,
          ...dom,
          aria,
          visible,
          enabled,
          editable,
          bounds,
        });
      });
    },
    click(snapshotId, ref, signal) {
      return run(signal, async (operationSignal) => {
        const element = locator(snapshotId, ref);
        invalidate();
        await element.click({ timeout: 15_000, signal: operationSignal });
        return capture(operationSignal);
      });
    },
    fill(snapshotId, ref, value, signal) {
      return run(signal, async (operationSignal) => {
        const element = locator(snapshotId, ref);
        invalidate();
        await element.fill(value, { timeout: 15_000, signal: operationSignal });
        return capture(operationSignal);
      });
    },
    errors(snapshotId, reload, signal) {
      return run(signal, async (operationSignal) => {
        owned(snapshotId);
        const typed = await passwordValues();
        if (reload) await reloadPage(operationSignal);
        const result = reload
          ? (await capture(operationSignal)).snapshotId
          : snapshotId;
        const secrets = secretValues([...typed, ...(await passwordValues())]);
        return pageErrorsSchema.parse({
          snapshotId: result,
          url: cleanUrl(page.url()) ?? "",
          ...errorLog.list(secrets),
        });
      });
    },
    close,
  };
}
