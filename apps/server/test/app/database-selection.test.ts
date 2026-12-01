import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { createMigratedConnection } from "@pult/db/testing";
import { assertServerDatabaseSelection } from "../../src/database-selection.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function dataDirectory(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "pult-database-selection-"));
  roots.push(root);
  return root;
}

it("не создаёт пустую базу рядом с единственной прежней bb.db", async () => {
  const root = await dataDirectory();
  const db = createMigratedConnection();
  try {
    await db.$client.backup(join(root, "bb.db"));
  } finally {
    db.$client.close();
  }

  expect(() =>
    assertServerDatabaseSelection(root, join(root, "pult.db")),
  ).toThrow(/bb\.db.*pult\.db/);

  await expect(stat(join(root, "pult.db"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

it("разрешает существующую pult.db при наличии соседней bb.db", async () => {
  const root = await dataDirectory();
  const db = createMigratedConnection();
  try {
    await db.$client.backup(join(root, "pult.db"));
    await db.$client.backup(join(root, "bb.db"));
  } finally {
    db.$client.close();
  }

  expect(() =>
    assertServerDatabaseSelection(root, join(root, "pult.db")),
  ).not.toThrow();
  expect(() =>
    assertServerDatabaseSelection(root, join(root, "bb.db")),
  ).toThrow(/pult\.db/);
});

it("разрешает первый запуск в пустом каталоге без создания файлов при проверке", async () => {
  const root = await dataDirectory();

  expect(() =>
    assertServerDatabaseSelection(root, join(root, "pult.db")),
  ).not.toThrow();

  await expect(stat(join(root, "pult.db"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});
