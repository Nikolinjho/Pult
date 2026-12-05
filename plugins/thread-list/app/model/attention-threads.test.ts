import { describe, expect, it } from "vitest";
import { buildAttentionThreadGroups } from "./attention-threads.js";
import { makeSidebarThread } from "./fixtures.js";

const NO_EXCLUSIONS: ReadonlySet<string> = new Set();

function ids(threads: readonly { id: string }[]): string[] {
  return threads.map((thread) => thread.id);
}

describe("buildAttentionThreadGroups", () => {
  it("кладёт поток с ожидающим вопросом в Needs you, а работающий — в Working", () => {
    const groups = buildAttentionThreadGroups({
      threads: [
        makeSidebarThread({ id: "thr_waiting", hasPendingInteraction: true }),
        makeSidebarThread({ id: "thr_running", status: "active" }),
        makeSidebarThread({ id: "thr_idle" }),
      ],
      excludedThreadIds: NO_EXCLUSIONS,
    });
    expect(ids(groups.needsYou)).toEqual(["thr_waiting"]);
    expect(ids(groups.working)).toEqual(["thr_running"]);
    expect([...groups.attentionThreadIds].sort()).toEqual([
      "thr_running",
      "thr_waiting",
    ]);
  });

  it("поднимает корень вместе с поддеревом, если вопрос задал дочерний поток", () => {
    const groups = buildAttentionThreadGroups({
      threads: [
        makeSidebarThread({ id: "thr_root", status: "active" }),
        makeSidebarThread({
          id: "thr_child",
          parentThreadId: "thr_root",
          hasPendingInteraction: true,
        }),
        makeSidebarThread({
          id: "thr_grandchild",
          parentThreadId: "thr_child",
        }),
      ],
      excludedThreadIds: NO_EXCLUSIONS,
    });
    expect(ids(groups.needsYou).sort()).toEqual([
      "thr_child",
      "thr_grandchild",
      "thr_root",
    ]);
    expect(groups.working).toEqual([]);
  });

  it("считает stopping и starting работой, а error и pending — нет", () => {
    const groups = buildAttentionThreadGroups({
      threads: [
        makeSidebarThread({ id: "thr_starting", status: "starting" }),
        makeSidebarThread({ id: "thr_stopping", status: "stopping" }),
        makeSidebarThread({ id: "thr_error", status: "error" }),
        makeSidebarThread({ id: "thr_pending", status: "pending" }),
      ],
      excludedThreadIds: NO_EXCLUSIONS,
    });
    expect(ids(groups.working).sort()).toEqual([
      "thr_starting",
      "thr_stopping",
    ]);
  });

  it("оставляет закреплённые, архивные и скрытые потоки на месте", () => {
    const groups = buildAttentionThreadGroups({
      threads: [
        makeSidebarThread({
          id: "thr_pinned",
          hasPendingInteraction: true,
          pinnedAt: 5,
        }),
        makeSidebarThread({
          id: "thr_archived",
          status: "active",
          archivedAt: 5,
        }),
        makeSidebarThread({
          id: "thr_hidden",
          hasPendingInteraction: true,
          isHidden: true,
        }),
      ],
      excludedThreadIds: new Set(["thr_pinned"]),
    });
    expect(groups.attentionThreadIds.size).toBe(0);
  });

  it("не переносит дочерний поток закреплённого родителя", () => {
    const groups = buildAttentionThreadGroups({
      threads: [
        makeSidebarThread({ id: "thr_pinned_root", pinnedAt: 5 }),
        makeSidebarThread({
          id: "thr_pinned_child",
          parentThreadId: "thr_pinned_root",
          status: "active",
        }),
      ],
      excludedThreadIds: new Set(["thr_pinned_root", "thr_pinned_child"]),
    });
    expect(groups.attentionThreadIds.size).toBe(0);
  });
});
