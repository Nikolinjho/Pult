import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { backupDatabase } from "../../../scripts/lib/database-backup.mjs";

async function dataDirectory(content) {
  const dataDir = await mkdtemp(join(tmpdir(), "database-backup-"));
  onTestFinished(() => rm(dataDir, { recursive: true, force: true }));
  const write = async (text) => {
    await writeFile(join(dataDir, "pult.db"), text);
    await writeFile(join(dataDir, "pult.db-wal"), `${text}-wal`);
  };
  if (content) await write(content);
  return { dataDir, write, list: () => readdir(join(dataDir, "backups")) };
}

it("копирует базу вместе с журналом и не трогает оригинал", async () => {
  const { dataDir } = await dataDirectory("stable");
  const backup = await backupDatabase({ dataDir, version: "1.0.0" });
  expect(backup).toBe(join(dataDir, "backups", "pult-1.0.0.db"));
  expect(await readFile(backup, "utf8")).toBe("stable");
  expect(await readFile(`${backup}-wal`, "utf8")).toBe("stable-wal");
  expect(await readFile(join(dataDir, "pult.db"), "utf8")).toBe("stable");
});

it("хранит последнюю копию обычного релиза и последнюю копию RC", async () => {
  const { dataDir, write, list } = await dataDirectory("old");
  await backupDatabase({ dataDir, version: "0.9.0" });
  await backupDatabase({ dataDir, version: "1.0.0" });
  await backupDatabase({ dataDir, version: "1.1.0-rc.1" });
  await write("new");
  const last = await backupDatabase({ dataDir, version: "1.1.0-rc.2" });
  expect((await list()).sort()).toEqual([
    "pult-1.0.0.db",
    "pult-1.0.0.db-wal",
    "pult-1.1.0-rc.2.db",
    "pult-1.1.0-rc.2.db-wal",
  ]);
  expect(await readFile(last, "utf8")).toBe("new");
});

it("при сбое копирования сохраняет прежнюю копию", async () => {
  const { dataDir, list } = await dataDirectory("stable");
  await backupDatabase({ dataDir, version: "1.0.0" });
  await rm(join(dataDir, "pult.db"));
  expect(await backupDatabase({ dataDir, version: "1.0.1" })).toBeNull();
  await expect(
    backupDatabase({ dataDir, version: "../escape" }),
  ).rejects.toThrow();
  expect((await list()).sort()).toEqual(["pult-1.0.0.db", "pult-1.0.0.db-wal"]);
});
