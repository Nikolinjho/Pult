// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import type { ThreadRuntimeDisplayStatus } from "@pult/domain";
import type { ProviderCommand } from "@pult/server-contract";
import { createDeferredPromise } from "@pult/test-helpers";
import { makeThreadWithRuntime } from "@pult/test-helpers/domain-fixtures";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ThreadCompactionActivity } from "@/components/thread/timeline/thread-compaction-activity";
import { PultHttpError, sdk } from "@/lib/sdk";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import {
  describeCompactionError,
  useThreadContextCompaction,
} from "./useThreadContextCompaction";

vi.mock("@/lib/sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/sdk")>();
  return {
    ...actual,
    sdk: {
      projects: { commands: vi.fn() },
      threads: { compact: vi.fn(), get: vi.fn() },
    },
  };
});

const compactCommand: ProviderCommand = {
  name: "compact",
  source: "command",
  origin: "builtin",
  description: "Compact the thread",
  argumentHint: null,
};

const conflict = (message: string) =>
  new PultHttpError({ body: { message }, code: null, message, status: 409 });

const UNSUPPORTED = "Provider does not support manual context compaction";

interface Props {
  activity: ThreadCompactionActivity;
  displayStatus: ThreadRuntimeDisplayStatus;
  isSending: boolean;
}

function renderCompaction(overrides: Partial<Props> = {}) {
  const { wrapper } = createQueryClientTestHarness();
  return renderHook(
    ({ activity, displayStatus, isSending }: Props) =>
      useThreadContextCompaction({
        activity,
        isSending,
        thread: makeThreadWithRuntime({
          id: "thr_compact",
          runtime: { displayStatus },
        }),
      }),
    {
      initialProps: {
        activity: null,
        displayStatus: "idle",
        isSending: false,
        ...overrides,
      },
      wrapper,
    },
  );
}

async function openCard(view: ReturnType<typeof renderCompaction>) {
  act(() => view.result.current.onCardOpen());
  await waitFor(() => expect(view.result.current.compaction).not.toBeNull());
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(sdk.projects.commands).mockResolvedValue({
    commands: [],
    supportsManualCompaction: true,
  });
});

describe("useThreadContextCompaction", () => {
  it("запрашивает каталог команд только после открытия карточки", async () => {
    const view = renderCompaction();
    expect(view.result.current.compaction).toBeNull();
    expect(sdk.projects.commands).not.toHaveBeenCalled();
    await openCard(view);
    expect(sdk.projects.commands).toHaveBeenCalledOnce();
    expect(view.result.current.compaction?.status).toBe("ready");
  });

  it("скрывает кнопку, если provider не умеет сжимать историю, хотя у него есть своя команда compact", async () => {
    vi.mocked(sdk.projects.commands).mockResolvedValue({
      commands: [compactCommand],
      supportsManualCompaction: false,
    });
    const view = renderCompaction();
    act(() => view.result.current.onCardOpen());
    await waitFor(() => expect(sdk.projects.commands).toHaveBeenCalledOnce());
    await act(async () => {});
    expect(view.result.current.compaction).toBeNull();
  });

  it.each([
    ["idle", null, false, "ready"],
    ["error", null, false, "ready"],
    ["idle", null, true, "busy"],
    ["active", null, false, "busy"],
    ["stopping", null, false, "busy"],
    ["active", "running", false, "compacting"],
    ["waiting-for-host", "running", false, "waiting-for-machine"],
  ] as const)(
    "тред %s, сжатие %s, отправка %s: состояние %s",
    async (displayStatus, activity, isSending, expected) => {
      const view = renderCompaction({ activity, displayStatus, isSending });
      await openCard(view);
      expect(view.result.current.compaction?.status).toBe(expected);
    },
  );

  it("отправляет один запрос при повторных нажатиях", async () => {
    const request = createDeferredPromise<never>();
    vi.mocked(sdk.threads.compact).mockReturnValue(request.promise);
    const view = renderCompaction();
    await openCard(view);
    const compact = view.result.current.compaction!.onCompact;
    act(() => {
      compact();
      compact();
    });
    await waitFor(() => expect(view.result.current.isPending).toBe(true));
    act(() => view.result.current.compaction!.onCompact());
    expect(view.result.current.compaction?.status).toBe("compacting");
    expect(sdk.threads.compact).toHaveBeenCalledOnce();
    expect(sdk.threads.compact).toHaveBeenCalledWith({
      threadId: "thr_compact",
    });
  });

  it("показывает ошибку, снова даёт нажать и забывает ошибку, когда тред занят", async () => {
    vi.mocked(sdk.threads.compact).mockRejectedValue(
      conflict("Thread is not idle"),
    );
    const view = renderCompaction();
    await openCard(view);
    act(() => view.result.current.compaction!.onCompact());
    await waitFor(() =>
      expect(view.result.current.compaction?.error).toBe(
        "Couldn't compact the history. Wait a few seconds and try again.",
      ),
    );
    expect(view.result.current.compaction?.status).toBe("ready");
    view.rerender({
      activity: null,
      displayStatus: "active",
      isSending: false,
    });
    await waitFor(() =>
      expect(view.result.current.compaction?.error).toBeNull(),
    );
  });

  it("отказ provider переводит кнопку в состояние «не поддерживается»", async () => {
    vi.mocked(sdk.threads.compact).mockRejectedValue(conflict(UNSUPPORTED));
    const view = renderCompaction();
    await openCard(view);
    act(() => view.result.current.compaction!.onCompact());
    await waitFor(() =>
      expect(view.result.current.compaction?.status).toBe("unsupported"),
    );
  });
});

describe("describeCompactionError", () => {
  it("называет следующий шаг для каждой причины", () => {
    expect(describeCompactionError(null, null)).toBeNull();
    expect(describeCompactionError(null, "failed")).toBe(
      "The last compaction failed. The history may be unchanged. Try again.",
    );
    expect(describeCompactionError(new Error("Failed to fetch"), null)).toBe(
      "Could not reach the server. Check that it is running and try again.",
    );
    expect(
      describeCompactionError(
        new PultHttpError({
          body: {
            code: "host_unavailable",
            message: "Host is disconnected",
            details: {
              reason: "disconnected",
              hostStatus: "disconnected",
              suspendedAt: null,
              destroyedAt: null,
            },
          },
          code: "host_unavailable",
          message: "Host is disconnected",
          status: 409,
        }),
        null,
      ),
    ).toBe("The machine is offline. Reconnect it, then compact again.");
  });
});
