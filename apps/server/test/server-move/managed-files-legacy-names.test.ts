import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LEGACY_ENV_PREFIX } from "@pult/config/legacy-names";
import { afterEach, describe, expect, it } from "vitest";
import {
  readServerManagedFiles,
  rewriteManagedAddresses,
} from "../../src/services/server-move/managed-files.js";

const LEGACY_APP_URL = `${LEGACY_ENV_PREFIX}APP_URL`;
const LEGACY_EXTERNAL_URL = `${LEGACY_ENV_PREFIX}EXTERNAL_URL`;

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
  it("не находит адреса в легаси-ключах config.json и env.json", async () => {
    const dataDir = await createDataDir({
      config: {
        config: { [LEGACY_APP_URL]: "http://laptop.example.test:38887" },
      },
      env: {
        env: { [LEGACY_EXTERNAL_URL]: "http://laptop.example.test:5173" },
      },
    });

    expect((await readServerManagedFiles(dataDir)).addresses).toEqual([]);
  });

  it("не переписывает адрес, заданный только легаси-ключом", async () => {
    const config = {
      config: { [LEGACY_APP_URL]: "http://laptop.example.test:38887" },
    };
    const dataDir = await createDataDir({ config });

    expect(
      await rewriteManagedAddresses({
        dataDir,
        fromOrigin: "http://laptop.example.test:38887",
        toUrl: "https://desk.example.test",
      }),
    ).toEqual([]);
    expect(
      JSON.parse(await readFile(join(dataDir, "config.json"), "utf8")),
    ).toEqual(config);
  });
});
