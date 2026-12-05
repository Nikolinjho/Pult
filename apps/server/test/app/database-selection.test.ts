import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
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

it("отказывается от базы с другим именем в каталоге данных", async () => {
  const root = await dataDirectory();

  expect(() =>
    assertServerDatabaseSelection(root, join(root, "other.db")),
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
