import { describe, expect, it, vi } from "vitest";
import { noopNotifier, type DbNotifier } from "../../src/notifier.js";
import {
  archiveThread,
  createThread,
  getThread,
  markThreadDeleted,
  snoozeThread,
  unsnoozeThread,
  wakeDueSnoozedThreads,
} from "../../src/data/threads.js";
import { createProject } from "../../src/data/projects.js";
import { upsertHost } from "../../src/data/hosts.js";
import { createMigratedConnection } from "../../src/testing.js";

function setup() {
  const db = createMigratedConnection();
  const host = upsertHost(db, noopNotifier, { name: "test-host" });
  const { project } = createProject(db, noopNotifier, {
    name: "sample-project",
    source: { type: "local_path", hostId: host.id, path: "/tmp/sample" },
  });
  const thread = createThread(db, noopNotifier, {
    projectId: project.id,
    providerId: "codex",
  });
  return { db, project, thread };
}

function spyNotifier(): DbNotifier & { notifyThread: ReturnType<typeof vi.fn> } {
  return {
    notifyThread: vi.fn(),
    notifyEnvironment: vi.fn(),
    notifyHost: vi.fn(),
    notifyProject: vi.fn(),
    notifySystem: vi.fn(),
  };
}

describe("отложенные треды", () => {
  it("откладывает тред и сообщает об изменении только при новом времени", () => {
    const { db, project, thread } = setup();
    const notifier = spyNotifier();

    const result = snoozeThread(db, notifier, {
      threadId: thread.id,
      until: 50_000,
    });

    expect(result.kind).toBe("snoozed");
    expect(getThread(db, thread.id)?.snoozedUntil).toBe(50_000);
    expect(notifier.notifyThread).toHaveBeenCalledWith(
      thread.id,
      ["snooze-changed"],
      { projectId: project.id },
    );

    snoozeThread(db, notifier, { threadId: thread.id, until: 50_000 });
    expect(notifier.notifyThread).toHaveBeenCalledTimes(1);

    snoozeThread(db, notifier, { threadId: thread.id, until: 90_000 });
    expect(getThread(db, thread.id)?.snoozedUntil).toBe(90_000);
    expect(notifier.notifyThread).toHaveBeenCalledTimes(2);
  });

  it("не откладывает архивный и удалённый тред", () => {
    const { db, project } = setup();
    const archived = createThread(db, noopNotifier, {
      projectId: project.id,
      providerId: "codex",
    });
    archiveThread(db, noopNotifier, archived.id);
    const deleted = createThread(db, noopNotifier, {
      projectId: project.id,
      providerId: "codex",
    });
    markThreadDeleted(db, noopNotifier, { threadId: deleted.id });

    expect(
      snoozeThread(db, noopNotifier, { threadId: archived.id, until: 10 })
        .kind,
    ).toBe("archived");
    expect(
      snoozeThread(db, noopNotifier, { threadId: deleted.id, until: 10 }).kind,
    ).toBe("not_found");
    expect(
      snoozeThread(db, noopNotifier, { threadId: "thr_missing", until: 10 })
        .kind,
    ).toBe("not_found");
  });

  it("снимает откладывание без пометки непрочитанным", () => {
    const { db, thread } = setup();
    const notifier = spyNotifier();
    snoozeThread(db, noopNotifier, { threadId: thread.id, until: 50_000 });
    const before = getThread(db, thread.id);

    const unsnoozed = unsnoozeThread(db, notifier, { threadId: thread.id });

    expect(unsnoozed?.snoozedUntil).toBeNull();
    expect(unsnoozed?.latestAttentionAt).toBe(before?.latestAttentionAt);
    expect(notifier.notifyThread).toHaveBeenCalledTimes(1);

    unsnoozeThread(db, notifier, { threadId: thread.id });
    expect(notifier.notifyThread).toHaveBeenCalledTimes(1);
  });

  it("будит только треды, чьё время наступило, и поднимает их как непрочитанные", () => {
    const { db, project, thread } = setup();
    const later = createThread(db, noopNotifier, {
      projectId: project.id,
      providerId: "codex",
    });
    const notifier = spyNotifier();
    snoozeThread(db, noopNotifier, { threadId: thread.id, until: 40_000 });
    snoozeThread(db, noopNotifier, { threadId: later.id, until: 90_000 });

    const woken = wakeDueSnoozedThreads(db, notifier, { now: 60_000 });

    expect(woken.map((row) => row.id)).toEqual([thread.id]);
    const wokenRow = getThread(db, thread.id);
    expect(wokenRow?.snoozedUntil).toBeNull();
    expect(wokenRow?.latestAttentionAt).toBe(60_000);
    expect(wokenRow?.updatedAt).toBe(60_000);
    expect(getThread(db, later.id)?.snoozedUntil).toBe(90_000);
    expect(notifier.notifyThread).toHaveBeenCalledWith(
      thread.id,
      ["snooze-changed", "read-state-changed"],
      { projectId: project.id },
    );

    expect(wakeDueSnoozedThreads(db, notifier, { now: 60_000 })).toEqual([]);
  });
});
