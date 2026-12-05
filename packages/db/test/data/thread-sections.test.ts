import { afterEach, describe, expect, it } from "vitest";
import { createMigratedConnection } from "../../src/testing.js";
import {
  createProject,
  createThread,
  createThreadSection,
  deleteThreadSection,
  getThread,
  listThreadSections,
  renameThreadSection,
  updateThread,
  upsertHost,
} from "../../src/data/index.js";
import { noopNotifier } from "../../src/notifier.js";

type TestDb = ReturnType<typeof createMigratedConnection>;

const connections: TestDb[] = [];
afterEach(() => {
  for (const db of connections.splice(0)) db.$client.close();
});

function setup() {
  const db = createMigratedConnection();
  connections.push(db);
  const host = upsertHost(db, noopNotifier, { name: "test-host" });
  const project = createProject(db, noopNotifier, {
    name: "Sample",
    source: { type: "local_path", hostId: host.id, path: "/tmp/sample" },
  }).project;
  const thread = () =>
    createThread(db, noopNotifier, {
      projectId: project.id,
      providerId: "codex",
    });
  return { db, thread };
}

function created(db: TestDb, name: string) {
  const result = createThreadSection(db, noopNotifier, { name });
  if (result.status !== "created") throw new Error(`${name} already exists`);
  return result.section;
}

describe("thread sections", () => {
  it("сохраняет папки и перенос в них нескольких тредов", () => {
    const { db, thread } = setup();
    const reviews = created(db, "Reviews");
    const later = created(db, "Later");
    const [first, second, third] = [thread(), thread(), thread()];

    for (const target of [first, second]) {
      updateThread(db, noopNotifier, target.id, { sectionId: reviews.id });
    }
    updateThread(db, noopNotifier, third.id, { sectionId: later.id });

    expect(listThreadSections(db).map((section) => section.name)).toEqual([
      "Later",
      "Reviews",
    ]);
    expect(
      [first, second, third].map((target) => getThread(db, target.id)?.sectionId),
    ).toEqual([reviews.id, reviews.id, later.id]);
  });

  it("не создаёт второй папки с тем же именем после обрезки пробелов", () => {
    const { db } = setup();
    const reviews = created(db, "Reviews");

    const duplicate = createThreadSection(db, noopNotifier, {
      name: "  Reviews ",
    });

    expect(duplicate).toEqual({ status: "duplicate", section: reviews });
    expect(listThreadSections(db)).toHaveLength(1);
    expect(() =>
      createThreadSection(db, noopNotifier, { name: "   " }),
    ).toThrow("Thread section name cannot be empty");
  });

  it("переименование сохраняет треды в папке и отклоняет занятое имя", () => {
    const { db, thread } = setup();
    const reviews = created(db, "Reviews");
    created(db, "Later");
    const member = thread();
    updateThread(db, noopNotifier, member.id, { sectionId: reviews.id });

    expect(
      renameThreadSection(db, noopNotifier, { id: reviews.id, name: "Later" }),
    ).toMatchObject({ status: "duplicate" });
    expect(
      renameThreadSection(db, noopNotifier, {
        id: reviews.id,
        name: "Code review",
      }),
    ).toMatchObject({ status: "renamed", result: { name: "Code review" } });

    expect(getThread(db, member.id)?.sectionId).toBe(reviews.id);
    expect(
      renameThreadSection(db, noopNotifier, { id: "missing", name: "Other" }),
    ).toEqual({ status: "not_found" });
  });

  it("удаление папки возвращает её треды в общий список и не трогает другие папки", () => {
    const { db, thread } = setup();
    const reviews = created(db, "Reviews");
    const later = created(db, "Later");
    const [first, second, other] = [thread(), thread(), thread()];
    for (const target of [first, second]) {
      updateThread(db, noopNotifier, target.id, { sectionId: reviews.id });
    }
    updateThread(db, noopNotifier, other.id, { sectionId: later.id });

    expect(deleteThreadSection(db, noopNotifier, { id: reviews.id })).toEqual({
      id: reviews.id,
      name: "Reviews",
      updatedThreadCount: 2,
    });

    expect(listThreadSections(db).map((section) => section.id)).toEqual([
      later.id,
    ]);
    expect(
      [first, second, other].map((target) => getThread(db, target.id)?.sectionId),
    ).toEqual([null, null, later.id]);
    expect(deleteThreadSection(db, noopNotifier, { id: reviews.id })).toBeNull();
  });
});
