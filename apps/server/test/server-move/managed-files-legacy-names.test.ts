import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyEnvName } from "@pult/config/legacy-names";
import { afterEach, describe, expect, it } from "vitest";
import {
  readServerManagedFiles,
  rewriteManagedAddresses,
} from "../../src/services/server-move/managed-files.js";

function legacy(name: string): string {
  const legacyName = legacyEnvName(name);
  if (legacyName === null) {
    throw new Error(`${name} has no legacy twin`);
  }
  return legacyName;
}

const dataDirs: string[] = [];

async function createDataDir(files: {
  config?: unknown;
  env?: unknown;
}): Promise<string> {
  const dataDir = await mkdtemp(join(tmpdir(), "pult-managed-files-"));
  dataDirs.push(dataDir);
  if (files.config !== undefined) {
    await writeFile(join(dataDir, "config.json"), JSON.stringify(files.config));
  }
  if (files.env !== undefined) {
    await writeFile(join(dataDir, "env.json"), JSON.stringify(files.env));
  }
  return dataDir;
}

afterEach(async () => {
  await Promise.all(
    dataDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("управляемые файлы со старыми ключами", () => {
  it("находит адреса из легаси-ключей config.json и env.json", async () => {
    const dataDir = await createDataDir({
      config: {
        config: {
          [legacy("PULT_APP_URL")]: "http://laptop.example.test:38887",
        },
      },
      env: {
        env: {
          [legacy("PULT_EXTERNAL_URL")]: "http://laptop.example.test:5173",
        },
      },
    });

    expect((await readServerManagedFiles(dataDir)).addresses).toEqual([
      {
        file: "config.json",
        key: "PULT_APP_URL",
        value: "http://laptop.example.test:38887",
      },
      {
        file: "env.json",
        key: "PULT_EXTERNAL_URL",
        value: "http://laptop.example.test:5173",
      },
    ]);
  });

  it("переписывает адрес, заданный только легаси-ключом", async () => {
    const dataDir = await createDataDir({
      config: {
        config: {
          [legacy("PULT_APP_URL")]: "http://laptop.example.test:38887",
        },
      },
    });

    expect(
      await rewriteManagedAddresses({
        dataDir,
        fromOrigin: "http://laptop.example.test:38887",
        toUrl: "https://desk.example.test",
      }),
    ).toEqual(["PULT_APP_URL"]);
    expect(
      JSON.parse(await readFile(join(dataDir, "config.json"), "utf8")),
    ).toMatchObject({ config: { PULT_APP_URL: "https://desk.example.test" } });
  });
});
