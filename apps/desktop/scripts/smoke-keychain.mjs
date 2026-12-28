import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const service = "Pult Keychain Smoke";
const account = `smoke-${randomUUID()}`;
const directory = await mkdtemp(join(tmpdir(), "pult-keychain-smoke-"));
try {
  const bundle = join(directory, "keychain.cjs");
  await build({
    entryPoints: [
      fileURLToPath(
        new URL("../src/browser-logins/keychain.ts", import.meta.url),
      ),
    ],
    outfile: bundle,
    bundle: true,
    platform: "node",
    format: "cjs",
    logLevel: "error",
    conditions: ["source"],
  });
  const { createKeychainStore } = await import(pathToFileURL(bundle).href);
  const store = createKeychainStore();
  try {
    for (const secret of [`па"роль 'с' пробелами \\ 🔑`, "a".repeat(1024)]) {
      await store.write(service, account, secret);
      assert.ok((await store.read(service, account)) === secret);
    }
  } finally {
    await store.remove(service, account);
  }
  assert.equal(await store.read(service, account), null);
  console.log("keychain smoke ok");
} finally {
  await rm(directory, { recursive: true, force: true });
}
