// @vitest-environment jsdom
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";
import type { WorkflowRunView } from "./ui-contract.js";

const app = await loadPluginApp(() => import("./app"));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const message = {
  id: "msg_1",
  threadId: "thr_origin",
  turnId: "turn_1",
  projectId: "proj_1",
};

const run: WorkflowRunView = {
  id: "wfr_11111111-1111-4111-8111-111111111111",
  name: "Review the release",
  description: "Run independent checks before shipping.",
  status: "running",
  currentPhase: "Review",
  phases: [
    {
      title: "Discover",
      detail: "Inspect the changed surface.",
      calls: [
        {
          id: "wfc_1",
          index: 0,
          label: "Inspect implementation",
          phase: "Discover",
          status: "succeeded",
          provider: "codex",
          model: "gpt-5.6",
          reasoningLevel: "medium",
          cached: false,
          childThreadId: "thr_worker_1",
          providerRetryAttempts: 0,
          repairAttempts: 0,
          error: null,
          createdAt: 1_000,
          startedAt: 1_100,
          finishedAt: 2_100,
        },
      ],
    },
    {
      title: "Review",
      detail: "Challenge the combined result.",
      calls: [
        {
          id: "wfc_2",
          index: 1,
          label: "Adversarial review",
          phase: "Review",
          status: "running",
          provider: "claude",
          model: "claude-opus-4-6",
          reasoningLevel: "high",
          cached: false,
          childThreadId: "thr_worker_2",
          providerRetryAttempts: 0,
          repairAttempts: 0,
          error: null,
          createdAt: 2_200,
          startedAt: 2_300,
          finishedAt: null,
        },
      ],
    },
  ],
  unphasedCalls: [],
  resultAvailable: false,
  error: null,
  createdAt: 900,
  startedAt: 1_000,
  finishedAt: null,
};

describe("workflow composer banner", () => {
  const banner = app.composerCustomizations[0]!.banners![0]!;

  it("renders active runs for the composer scope thread", async () => {
    const queuedRun: WorkflowRunView = {
      ...run,
      id: "wfr_22222222-2222-4222-8222-222222222222",
      name: "Queue release notes",
      status: "queued",
      currentPhase: null,
      phases: [],
      startedAt: null,
    };
    const slot = renderSlot(
      banner,
      {},
      {
        composer: {
          scope: { kind: "thread", threadId: "thr_scope" },
        },
        rpc: {
          workflowActiveRuns: (input) => {
            expect(input).toEqual({ threadId: "thr_scope" });
            return { runs: [run, queuedRun] };
          },
        },
      },
    );

    fireEvent.click(
      await slot.findByRole("button", {
        name: "2 workflows running. Show all",
      }),
    );
    expect(slot.getByText("Review the release")).toBeTruthy();
    expect(slot.getByText("Queue release notes")).toBeTruthy();
    expect(slot.getByText("Review")).toBeTruthy();
    expect(slot.getByText("1/2 agents")).toBeTruthy();
    expect(slot.getAllByRole("region", { name: "Workflow" })).toHaveLength(2);
    expect(
      slot.getByRole("button", {
        name: /open workflow review.*in side panel/i,
      }),
    ).toBeTruthy();
  });

  it("auto-collapses multiple active runs into a stack that expands to every run", async () => {
    const runs = [1, 2, 3, 4].map((index) => ({
      ...run,
      id: `wfr_${index}1111111-1111-4111-8111-111111111111`,
      name: `Build ${index}`,
    }));
    const slot = renderSlot(
      banner,
      {},
      {
        composer: {
          scope: { kind: "thread", threadId: "thr_scope" },
        },
        rpc: { workflowActiveRuns: () => ({ runs }) },
      },
    );

    const stack = await slot.findByRole("button", {
      name: "4 workflows running. Show all",
    });
    expect(stack.getAttribute("aria-expanded")).toBe("false");
    expect(slot.getByText("4")).toBeTruthy();
    expect(
      slot.container.querySelectorAll("[data-prompt-stack-peek]"),
    ).toHaveLength(2);
    expect(slot.queryAllByRole("region", { name: "Workflow" })).toHaveLength(0);

    fireEvent.click(stack);
    expect(slot.getAllByRole("region", { name: "Workflow" })).toHaveLength(4);
    const collapse = slot.getByRole("button", { name: "Collapse 4 workflows" });
    expect(collapse.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(collapse);
    expect(
      slot.container.querySelectorAll("[data-prompt-stack-peek]"),
    ).toHaveLength(0);

    fireEvent.click(collapse);
    expect(slot.queryAllByRole("region", { name: "Workflow" })).toHaveLength(0);
    expect(document.activeElement).toBe(
      slot.getByRole("button", { name: "4 workflows running. Show all" }),
    );
  });

  it("re-collapses the stack after every run finishes and new runs start", async () => {
    const runs = [1, 2].map((index) => ({
      ...run,
      id: `wfr_${index}1111111-1111-4111-8111-111111111111`,
      name: `Build ${index}`,
    }));
    let current: WorkflowRunView[] = runs;
    const slot = renderSlot(
      banner,
      {},
      {
        composer: {
          scope: { kind: "thread", threadId: "thr_scope" },
        },
        rpc: { workflowActiveRuns: () => ({ runs: current }) },
      },
    );

    fireEvent.click(
      await slot.findByRole("button", {
        name: "2 workflows running. Show all",
      }),
    );
    expect(
      slot.getByRole("button", { name: "Collapse 2 workflows" }),
    ).toBeTruthy();

    current = [];
    await slot.experimental_invalidateRpc(["runs:thr_scope"]);
    await waitFor(() =>
      expect(
        slot.queryByRole("button", { name: "Collapse 2 workflows" }),
      ).toBeNull(),
    );

    current = runs;
    await slot.experimental_invalidateRpc(["runs:thr_scope"]);
    expect(
      await slot.findByRole("button", {
        name: "2 workflows running. Show all",
      }),
    ).toBeTruthy();
  });

  it("expands from the card and collapses from the chevron row with focus following", async () => {
    const slot = renderSlot(
      banner,
      {},
      {
        composer: {
          scope: { kind: "thread", threadId: "thr_scope" },
        },
        rpc: { workflowActiveRuns: () => ({ runs: [run] }) },
      },
    );

    const toggle = await slot.findByRole("button", {
      name: "Workflow: Review the release",
    });
    expect(toggle.tagName).toBe("BUTTON");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    toggle.focus();
    expect(document.activeElement).toBe(toggle);

    const body = document.getElementById(toggle.getAttribute("aria-controls")!);
    expect(body?.getAttribute("role")).toBe("region");
    expect(body?.getAttribute("aria-labelledby")).toBe(toggle.id);
    expect(body?.getAttribute("aria-hidden")).toBe("true");
    expect(body?.className).toContain("grid-rows-[0fr]");
    expect(body?.className).toContain("motion-reduce:transition-none");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(body?.getAttribute("aria-hidden")).toBe("false");
    expect(body?.className).toContain("grid-rows-[1fr]");
    expect(slot.getByText("Adversarial review")).toBeTruthy();
    expect(slot.getByRole("button", { name: /Review0\/1/ })).toBeTruthy();
    const collapse = slot.getByRole("button", {
      name: "Collapse workflow Review the release",
    });
    expect(document.activeElement).toBe(collapse);

    fireEvent.click(collapse);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(body?.getAttribute("aria-hidden")).toBe("true");
    expect(body?.hasAttribute("inert")).toBe(true);
    expect(document.activeElement).toBe(toggle);
  });

  it("preserves each run's expansion state across refreshes", async () => {
    let reads = 0;
    const slot = renderSlot(
      banner,
      {},
      {
        composer: {
          scope: { kind: "thread", threadId: "thr_scope" },
        },
        rpc: {
          workflowActiveRuns: () => {
            reads += 1;
            return {
              runs: [
                { ...run, currentPhase: reads > 1 ? "Discover" : "Review" },
              ],
            };
          },
        },
      },
    );

    const toggle = await slot.findByRole("button", {
      name: "Workflow: Review the release",
    });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    await slot.experimental_invalidateRpc(["runs:thr_scope"]);
    expect(reads).toBe(2);
    expect(toggle.isConnected).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  it("renders null when the scope thread has no active runs", async () => {
    const slot = renderSlot(
      banner,
      {},
      {
        composer: {
          scope: { kind: "thread", threadId: "thr_idle" },
        },
        rpc: { workflowActiveRuns: () => ({ runs: [] }) },
      },
    );

    await waitFor(() => expect(slot.rpcCalls).toHaveLength(1));
    expect(slot.container.childElementCount).toBe(0);
  });

  it("refreshes only for its own thread's runs and keeps runs through a failed refresh", async () => {
    let runs: WorkflowRunView[] = [];
    let failing = false;
    const slot = renderSlot(
      banner,
      {},
      {
        composer: {
          scope: { kind: "thread", threadId: "thr_idle" },
        },
        rpc: {
          workflowActiveRuns: () => {
            if (failing) throw new Error("outage");
            return { runs };
          },
        },
      },
    );

    await waitFor(() => expect(slot.rpcCalls).toHaveLength(1));
    await slot.experimental_invalidateRpc(["runs:thr_other"]);
    expect(slot.rpcCalls).toHaveLength(1);

    runs = [run];
    await slot.experimental_invalidateRpc(["runs:thr_idle"]);
    expect(await slot.findByText("Review the release")).toBeTruthy();
    expect(slot.rpcCalls).toHaveLength(2);

    failing = true;
    await slot.experimental_invalidateRpc(["runs:thr_idle"]);
    await waitFor(() => expect(slot.rpcCalls).toHaveLength(3));
    expect((await slot.findByRole("status")).textContent).toContain("outage");
    expect(slot.getByText("Review the release")).toBeTruthy();

    failing = false;
    runs = [];
    fireEvent.click(slot.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(slot.queryByText("Review the release")).toBeNull(),
    );
  });

  it("opens the run in the workflow side panel without stopping it", async () => {
    const openTab = vi.fn(() => true);
    const slot = renderSlot(
      banner,
      {},
      {
        composer: {
          scope: { kind: "thread", threadId: "thr_scope" },
        },
        experimental_panel: { openTab },
        rpc: {
          workflowActiveRuns: () => ({ runs: [run] }),
        },
      },
    );

    fireEvent.click(
      await slot.findByRole("button", {
        name: /open workflow review.*in side panel/i,
      }),
    );
    expect(openTab).toHaveBeenCalledWith({
      tab: {
        id: "workflow-run",
        context: { kind: "thread" },
        availability: "action",
      },
      title: "Review the release",
      params: { runId: run.id },
    });
    expect(
      slot.rpcCalls.some((call) => call.method === "workflowStopRun"),
    ).toBe(false);
  });
});

describe("workflow-preview directive", () => {
  it("rejects untrusted attributes before making an RPC call", async () => {
    const slot = renderSlot(
      app.messageDirectives[0]!,
      {
        attributes: { run: run.id, surprise: "true" },
        source: `::workflow-preview{run="${run.id}" surprise="true"}`,
        message,
        openWorkspaceFile: null,
      },
      { rpc: {} },
    );

    expect((await slot.findByRole("alert")).textContent).toMatch(
      /requires exactly one valid run attribute/i,
    );
    expect(slot.rpcCalls).toEqual([]);
  });

  it("обновляет подсказку о прокрутке при раскрытии шага без изменения высоты карточки", async () => {
    const observed = new Set<Element>();
    let notify: (target: Element) => void;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: (entries: { target: Element }[]) => void) {
          notify = (target) => callback([{ target }]);
        }
        observe(target: Element) {
          observed.add(target);
        }
        unobserve(target: Element) {
          observed.delete(target);
        }
        disconnect() {
          observed.clear();
        }
      },
    );
    const slot = renderSlot(
      app.messageDirectives[0]!,
      {
        attributes: { run: run.id },
        source: `::workflow-preview{run="${run.id}"}`,
        message,
        openWorkspaceFile: null,
      },
      {
        uiPreferences: { "appearance.language": "ru" },
        rpc: { workflowRunView: () => ({ run }) },
      },
    );
    const area = await slot.findByRole("region", { name: "Этапы" });
    const content = area.firstElementChild!;
    expect(observed.has(area)).toBe(true);
    expect(observed.has(content)).toBe(true);
    const below = () =>
      slot.container.querySelector('[data-detail-scroll-fade="below"]');
    const toggle = slot.getByRole("button", { name: /Discover/ });
    Object.defineProperties(area, {
      clientHeight: { value: 288 },
      scrollHeight: {
        get: () =>
          toggle.getAttribute("aria-expanded") === "true" ? 450 : 288,
      },
    });
    area.scrollTop = 0;
    act(() => notify(area));
    expect(below()).toBeNull();
    fireEvent.click(toggle);
    act(() => notify(content));
    expect(below()).toBeTruthy();
    expect(area.tabIndex).toBe(0);
    area.scrollTop = 162;
    fireEvent.scroll(area);
    expect(below()).toBeNull();
    expect(
      slot.container.querySelector('[data-detail-scroll-fade="above"]'),
    ).toBeTruthy();
    area.scrollTop = 0;
    fireEvent.click(toggle);
    act(() => notify(content));
    expect(area.hasAttribute("tabindex")).toBe(false);
    expect(
      slot.container.querySelector("[data-detail-scroll-fade]"),
    ).toBeNull();
  });

  it("сохраняет ошибку раскрытого шага и одну внешнюю рамку при сбое обновления", async () => {
    const error = "error-" + "x".repeat(200);
    const failed = {
      ...run,
      status: "failed" as const,
      finishedAt: 4000,
      phases: [
        {
          ...run.phases[1]!,
          calls: [
            {
              ...run.phases[1]!.calls[0]!,
              error,
              status: "failed" as const,
              finishedAt: 4000,
            },
          ],
        },
      ],
    };
    let offline = false;
    const slot = renderSlot(
      app.messageDirectives[0]!,
      {
        attributes: { run: run.id },
        source: `::workflow-preview{run="${run.id}"}`,
        message,
        openWorkspaceFile: null,
      },
      {
        uiPreferences: { "appearance.language": "ru" },
        rpc: {
          workflowRunView: () => {
            if (offline) throw new Error("offline");
            return { run: failed };
          },
        },
      },
    );
    const toggle = await slot.findByRole("button", {
      name: `Workflow «${run.name}»`,
    });
    const card = toggle.closest("section")!;
    expect(card.classList.contains("border")).toBe(true);
    expect(toggle.classList.contains("ring-1")).toBe(false);
    expect(
      slot
        .getByRole("button", { name: /Review1\/1/ })
        .getAttribute("aria-expanded"),
    ).toBe("true");
    const worker = slot.getByRole("button", { name: /Adversarial review/ });
    expect(worker.textContent).toContain(error);
    expect(worker.querySelector('[data-icon="X"]')).toBeTruthy();
    expect(slot.getByText("Агенты 1/1")).toBeTruthy();
    expect(slot.getByText("3 с")).toBeTruthy();
    offline = true;
    await slot.experimental_invalidateRpc(["runs:thr_origin"]);
    expect((await slot.findByRole("status")).textContent).toContain(
      "Не удалось обновить данные",
    );
    expect(card.querySelector(".border")).toBeNull();
    offline = false;
    fireEvent.click(slot.getByRole("button", { name: "Повторить" }));
    await waitFor(() => expect(slot.queryByRole("status")).toBeNull());
    expect(worker.isConnected).toBe(true);
    expect(slot.rpcCalls.map(({ method }) => method)).toEqual(
      Array(3).fill("workflowRunView"),
    );
  });

  it("renders live phases and opens the matching shared thread panel", async () => {
    const openTab = vi.fn(() => true);
    const slot = renderSlot(
      app.messageDirectives[0]!,
      {
        attributes: { run: run.id },
        source: `::workflow-preview{run="${run.id}"}`,
        message,
        openWorkspaceFile: null,
      },
      {
        experimental_panel: { openTab },
        rpc: {
          workflowRunView: (input) => {
            expect(input).toEqual({ threadId: "thr_origin", runId: run.id });
            return { run };
          },
        },
      },
    );

    await slot.findByText("Review the release");
    expect(slot.getByText("Discover")).toBeTruthy();
    expect(slot.getAllByText("Review")).toHaveLength(1);
    expect(slot.getByText("Adversarial review")).toBeTruthy();
    expect(slot.getByText("claude · opus-4-6 · high")).toBeTruthy();
    expect(slot.queryByText("Running")).toBeNull();
    expect(
      slot.getByText("Review the release").className.includes("animate-shine"),
    ).toBe(true);
    expect(
      slot.getByText("Adversarial review").className.includes("animate-shine"),
    ).toBe(false);
    expect(
      slot.getAllByText("Review")[0]!.className.includes("animate-shine"),
    ).toBe(false);

    const workflowToggle = slot.getByRole("button", {
      name: "Workflow: Review the release",
    });
    fireEvent.click(workflowToggle);
    expect(workflowToggle.getAttribute("aria-expanded")).toBe("false");
    const collapsedRegion = document.getElementById(
      workflowToggle.getAttribute("aria-controls")!,
    );
    expect(collapsedRegion?.getAttribute("role")).toBe("region");
    expect(collapsedRegion?.getAttribute("aria-labelledby")).toBe(
      workflowToggle.id,
    );
    expect(collapsedRegion?.hasAttribute("inert")).toBe(true);
    expect(
      collapsedRegion?.querySelector('button[aria-expanded="true"]'),
    ).toBeTruthy();
    fireEvent.click(workflowToggle);

    fireEvent.click(slot.getByRole("button", { name: /open in right panel/i }));
    expect(openTab).toHaveBeenCalledWith({
      tab: {
        id: "workflow-run",
        context: { kind: "thread" },
        availability: "action",
      },
      title: "Review the release",
      params: { runId: run.id },
    });
  });

  it("opens actionable worker rows and leaves rows without a child thread inert", async () => {
    const runWithInertWorker: WorkflowRunView = {
      ...run,
      phases: run.phases.map((phase) => ({
        ...phase,
        calls: phase.calls.map((call) =>
          call.id === "wfc_1" ? { ...call, childThreadId: null } : call,
        ),
      })),
    };
    const slot = renderSlot(
      app.messageDirectives[0]!,
      {
        attributes: { run: run.id },
        source: `::workflow-preview{run="${run.id}"}`,
        message,
        openWorkspaceFile: null,
      },
      { rpc: { workflowRunView: () => ({ run: runWithInertWorker }) } },
    );

    await slot.findByText("Adversarial review");
    fireEvent.click(slot.getByRole("button", { name: /adversarial review/i }));
    expect(slot.navigateCalls).toContainEqual({
      method: "toThread",
      threadId: "thr_worker_2",
    });

    fireEvent.click(slot.getByRole("button", { name: /Discover1\/1/ }));
    const inertWorker = slot.getByText("Inspect implementation").parentElement;
    expect(inertWorker?.tagName).toBe("DIV");
  });

  it("keeps workers outside declared phases visible", async () => {
    const unphasedRun: WorkflowRunView = {
      ...run,
      currentPhase: null,
      phases: run.phases.map((phase) => ({
        ...phase,
        calls: phase.calls.map((call) => ({
          ...call,
          status: "succeeded" as const,
          finishedAt: 3_000,
        })),
      })),
      unphasedCalls: [
        {
          ...run.phases[0]!.calls[0]!,
          id: "wfc_other",
          label: "Unphased verification",
          phase: null,
          status: "running",
          finishedAt: null,
        },
      ],
    };
    const slot = renderSlot(
      app.messageDirectives[0]!,
      {
        attributes: { run: run.id },
        source: `::workflow-preview{run="${run.id}"}`,
        message,
        openWorkspaceFile: null,
      },
      { rpc: { workflowRunView: () => ({ run: unphasedRun }) } },
    );

    await slot.findByText("Other work");
    expect(slot.getByText("Unphased verification")).toBeTruthy();
  });

  it("recovers from initial and refresh failures without promising retries", async () => {
    let attempt = 0;
    const terminalRun: WorkflowRunView = {
      ...run,
      status: "succeeded",
      phases: run.phases.map((phase) => ({
        ...phase,
        calls: phase.calls.map((call) => ({
          ...call,
          status: "succeeded" as const,
          finishedAt: 4_000,
        })),
      })),
      finishedAt: 4_000,
    };
    const slot = renderSlot(
      app.messageDirectives[0]!,
      {
        attributes: { run: run.id },
        source: `::workflow-preview{run="${run.id}"}`,
        message,
        openWorkspaceFile: null,
      },
      {
        rpc: {
          workflowRunView: () => {
            attempt += 1;
            if (attempt === 1) throw new Error("initial outage");
            if (attempt === 3) throw new Error("refresh outage");
            return { run: attempt === 2 ? run : terminalRun };
          },
        },
      },
    );

    expect((await slot.findByRole("alert")).textContent).toMatch(
      /initial outage/i,
    );

    await slot.experimental_invalidateRpc(["runs:thr_origin"]);
    expect(await slot.findByText("Review the release")).toBeTruthy();
    expect(slot.queryByText("Complete")).toBeNull();

    await slot.experimental_invalidateRpc(["runs:thr_origin"]);
    expect((await slot.findByRole("status")).textContent).toBe(
      "Could not refresh: refresh outage",
    );
    expect(slot.getByText("Review the release")).toBeTruthy();

    fireEvent.click(slot.getByRole("button", { name: "Retry" }));
    expect(await slot.findByText("Complete")).toBeTruthy();
    expect(slot.queryByRole("status")).toBeNull();
    expect(attempt).toBe(4);
  });

  it("replaces a loaded missing run with a later read error", async () => {
    let failing = false;
    const slot = renderSlot(
      app.messageDirectives[0]!,
      {
        attributes: { run: run.id },
        source: `::workflow-preview{run="${run.id}"}`,
        message,
        openWorkspaceFile: null,
      },
      {
        rpc: {
          workflowRunView: () => {
            if (failing) throw new Error("server unavailable");
            return { run: null };
          },
        },
      },
    );

    expect((await slot.findByRole("alert")).textContent).toBe(
      "Workflow run not found.",
    );
    failing = true;
    await slot.experimental_invalidateRpc(["runs:thr_origin"]);
    await waitFor(() =>
      expect(slot.getByRole("alert").textContent).toBe("server unavailable"),
    );
  });

  it("keeps a running run's elapsed time ticking between refreshes and freezes it once finished", async () => {
    vi.useFakeTimers({
      now: 61_000,
      toFake: ["Date", "setInterval", "clearInterval"],
    });
    let finished = false;
    const slot = renderSlot(
      app.messageDirectives[0]!,
      {
        attributes: { run: run.id },
        source: `::workflow-preview{run="${run.id}"}`,
        message,
        openWorkspaceFile: null,
      },
      {
        rpc: {
          workflowRunView: () => ({
            run: finished
              ? { ...run, status: "succeeded" as const, finishedAt: 125_000 }
              : run,
          }),
        },
      },
    );

    expect(await slot.findByText("1m")).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(5_000));
    expect(slot.getByText("1m 5s")).toBeTruthy();

    finished = true;
    await slot.experimental_invalidateRpc(["runs:thr_origin"]);
    expect(await slot.findByText("2m 4s")).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(slot.getByText("2m 4s")).toBeTruthy();
    expect(slot.rpcCalls).toHaveLength(2);
  });

  it("renders successful empty phases as settled", async () => {
    const succeededRun: WorkflowRunView = {
      ...run,
      status: "succeeded",
      currentPhase: "Empty phase",
      phases: [{ title: "Empty phase", detail: null, calls: [] }],
      finishedAt: 4_000,
    };
    const slot = renderSlot(
      app.messageDirectives[0]!,
      {
        attributes: { run: run.id },
        source: `::workflow-preview{run="${run.id}"}`,
        message,
        openWorkspaceFile: null,
      },
      { rpc: { workflowRunView: () => ({ run: succeededRun }) } },
    );

    expect((await slot.findByText("Complete")).className).toContain(
      "text-success-foreground",
    );
    expect(
      slot
        .getAllByText("Empty phase")
        .some((element) => element.className.includes("line-through")),
    ).toBe(false);
    expect(
      slot
        .getAllByText("Empty phase")
        .some((element) => element.className.includes("no-underline")),
    ).toBe(true);
    expect(slot.getByText("not started")).toBeTruthy();
  });

  it("uses cancelled presentation for the run, phase, and call", async () => {
    const cancelledCall = {
      ...run.phases[1]!.calls[0]!,
      status: "cancelled" as const,
      finishedAt: 4_000,
    };
    const cancelledRun: WorkflowRunView = {
      ...run,
      status: "cancelled",
      phases: [{ title: "Review", detail: null, calls: [cancelledCall] }],
      finishedAt: 4_000,
    };
    const slot = renderSlot(
      app.messageDirectives[0]!,
      {
        attributes: { run: run.id },
        source: `::workflow-preview{run="${run.id}"}`,
        message,
        openWorkspaceFile: null,
      },
      { rpc: { workflowRunView: () => ({ run: cancelledRun }) } },
    );

    await slot.findByText("Cancelled");
    expect(slot.container.querySelectorAll('[data-icon="Pause"]')).toHaveLength(
      2,
    );
    expect(slot.container.querySelector('[data-icon="Check"]')).toBeNull();
  });
});

describe("workflow thread panel", () => {
  it("повторяет чтение после ошибки и оставляет остановку доступной после отказа", async () => {
    let offline = true;
    const slot = renderSlot(
      app.threadPanelActions[0]!,
      { threadId: "thr_origin", environment: null, params: { runId: run.id } },
      {
        uiPreferences: { "appearance.language": "ru" },
        rpc: {
          workflowRunView: () => {
            if (offline) throw new Error("offline");
            return { run };
          },
          workflowStopRun: () => {
            throw new Error("busy");
          },
        },
      },
    );
    expect((await slot.findByRole("alert")).textContent).toContain("offline");
    offline = false;
    fireEvent.click(slot.getByRole("button", { name: "Повторить" }));
    await slot.findByRole("heading", { name: "Этапы" });
    expect(
      slot.getByRole("heading", { name: "Сведения о запуске" }),
    ).toBeTruthy();
    const stop = slot.getByRole("button", { name: "Остановить workflow" });
    fireEvent.click(stop);
    expect((await slot.findByRole("alert")).textContent).toContain(
      "Не удалось остановить workflow. busy",
    );
    expect(stop.hasAttribute("disabled")).toBe(false);
    expect(slot.rpcCalls.map(({ method }) => method)).toEqual([
      "workflowRunView",
      "workflowRunView",
      "workflowStopRun",
    ]);
  });

  it("opens worker threads and stops an active run through typed RPC", async () => {
    let stopped = false;
    const slot = renderSlot(
      app.threadPanelActions[0]!,
      { threadId: "thr_origin", environment: null, params: { runId: run.id } },
      {
        rpc: {
          workflowRunView: () => ({
            run: stopped ? { ...run, status: "cancelled" as const } : run,
          }),
          workflowStopRun: (input) => {
            expect(input).toEqual({ threadId: "thr_origin", runId: run.id });
            stopped = true;
            return {
              stopped: true,
              run: { ...run, status: "cancelled" as const },
            };
          },
        },
      },
    );

    await slot.findByText("Run independent checks before shipping.");
    const scrollArea = slot.container.querySelector(
      '[data-detail-scroll-area="workflow-panel"]',
    );
    expect(scrollArea?.className).toContain("p-4");
    expect(scrollArea?.parentElement?.parentElement?.className).toContain(
      "bg-background",
    );
    expect(slot.queryByText("Inspect implementation")).toBeNull();
    expect(slot.getByText("Adversarial review")).toBeTruthy();
    fireEvent.click(slot.getByRole("button", { name: /Discover1\/1/ }));
    expect(slot.getByText("Inspect implementation")).toBeTruthy();
    fireEvent.click(slot.getByRole("button", { name: /adversarial review/i }));
    expect(slot.navigateCalls).toContainEqual({
      method: "toThread",
      threadId: "thr_worker_2",
    });

    fireEvent.click(slot.getByRole("button", { name: "Stop workflow" }));
    await waitFor(() => {
      expect(
        slot.rpcCalls.some((call) => call.method === "workflowStopRun"),
      ).toBe(true);
      expect(slot.getByText("Cancelled")).toBeTruthy();
    });
  });

  it.each([
    ["loading", () => new Promise<never>(() => undefined)],
    ["an initial RPC error", () => Promise.reject(new Error("Unavailable"))],
    ["no matching run", () => ({ run: null })],
  ])("keeps local spacing while showing %s", async (_name, workflowRunView) => {
    const slot = renderSlot(
      app.threadPanelActions[0]!,
      { threadId: "thr_origin", environment: null, params: { runId: run.id } },
      { rpc: { workflowRunView } },
    );

    await waitFor(() => {
      const state =
        slot.container.querySelector('[aria-busy="true"]') ??
        slot.container.querySelector('[role="alert"]');
      expect(state?.closest(".p-4")).toBeTruthy();
      expect(state?.className).not.toMatch(
        /\b(?:bg-muted|border|p-3|px-3|rounded-lg|rounded-md)\b/,
      );
    });
  });

  it("rejects restored panel params with unknown fields", async () => {
    const slot = renderSlot(
      app.threadPanelActions[0]!,
      {
        threadId: "thr_origin",
        environment: null,
        params: { runId: run.id, unexpected: true },
      },
      { rpc: {} },
    );

    expect((await slot.findByRole("alert")).textContent).toMatch(
      /invalid run parameters/i,
    );
    expect(slot.getByRole("alert").parentElement?.className).toContain("p-4");
    expect(slot.rpcCalls).toEqual([]);
  });
});
