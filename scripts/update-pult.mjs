import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { compareSemver } from "./lib/semver.mjs";
import {
  assertOutsidePultThread,
  createMacInstallSystem,
  reinstallPult,
  withInstallLock,
} from "./reinstall-pult.mjs";

const run = promisify(execFile);
const REPO = "Nikolinjho/Pult";
const self = fileURLToPath(import.meta.url);
const MAX_BYTES = 1024 * 1024 * 1024;

export function selectReleaseAsset(release, current, expected) {
  if (
    !/^\d+\.\d+\.\d+$/.test(expected) ||
    compareSemver(expected, current) <= 0 ||
    release?.tag_name !== `v${expected}` ||
    release.draft !== false ||
    release.prerelease !== false ||
    !Array.isArray(release.assets)
  ) {
    throw new Error("Requested update is not the latest stable upgrade.");
  }
  const name = `Pult-${expected}-arm64.dmg`;
  const asset = release.assets.find((entry) => entry?.name === name);
  if (
    !asset ||
    asset.state !== "uploaded" ||
    !Number.isSafeInteger(asset.size) ||
    asset.size <= 0 ||
    asset.size > MAX_BYTES ||
    typeof asset.digest !== "string" ||
    !/^sha256:[0-9a-f]{64}$/.test(asset.digest)
  )
    throw new Error("Missing or incomplete Apple Silicon release.");
  return {
    url: `https://github.com/${REPO}/releases/download/v${expected}/${name}`,
    size: asset.size,
    digest: asset.digest,
  };
}

export async function saveVerifiedImage(body, asset, image) {
  const hash = createHash("sha256");
  let size = 0;
  await pipeline(
    body,
    async function* (source) {
      for await (const chunk of source) {
        size += chunk.length;
        if (size > asset.size) throw new Error("Unexpected DMG size.");
        hash.update(chunk);
        yield chunk;
      }
    },
    createWriteStream(image, { flags: "wx", mode: 0o600 }),
  );
  if (size !== asset.size || `sha256:${hash.digest("hex")}` !== asset.digest) {
    throw new Error("DMG verification failed.");
  }
}

async function bundleVersion(bundle) {
  const { stdout } = await run("/usr/libexec/PlistBuddy", [
    "-c",
    "Print :CFBundleShortVersionString",
    join(bundle, "Contents", "Info.plist"),
  ]);
  return stdout.trim();
}

export async function withReleaseBundle(current, expected, install) {
  const response = await fetch(
    `https://api.github.com/repos/${REPO}/releases/latest`,
    {
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok) throw new Error("Could not check the latest release.");
  const asset = selectReleaseAsset(await response.json(), current, expected);
  const dir = await mkdtemp(join(tmpdir(), "pult-update-"));
  const image = join(dir, "update.dmg");
  const mount = join(dir, "volume");
  let mounted = false;
  try {
    const download = await fetch(asset.url, {
      signal: AbortSignal.timeout(15 * 60 * 1000),
    });
    if (!download.ok || !download.body)
      throw new Error("Could not download update.");
    await saveVerifiedImage(download.body, asset, image);
    await mkdir(mount);
    await run("/usr/bin/hdiutil", [
      "attach",
      "-readonly",
      "-nobrowse",
      "-mountpoint",
      mount,
      image,
    ]);
    mounted = true;
    const source = join(mount, "Pult.app");
    if (
      (await realpath(source)) !== join(await realpath(mount), "Pult.app") ||
      (await bundleVersion(source)) !== expected
    )
      throw new Error("Unexpected application in update.");
    return await install(source);
  } finally {
    if (mounted) await run("/usr/bin/hdiutil", ["detach", mount]);
    await rm(dir, { recursive: true, force: true });
  }
}

async function update(expected) {
  assertOutsidePultThread(process.env);
  if (process.platform !== "darwin" || process.arch !== "arm64" || !expected)
    throw new Error("Expected an Apple Silicon Mac and the requested version.");
  const destination = await realpath(resolve(dirname(self), "../../.."));
  if (
    ![
      join(homedir(), "Applications", "Pult.app"),
      "/Applications/Pult.app",
    ].includes(destination)
  )
    throw new Error("Move Pult to Applications before updating.");
  const system = createMacInstallSystem();
  await withInstallLock(destination, async () => {
    const current = await bundleVersion(destination);
    await system.inspect(destination);
    await withReleaseBundle(current, expected, async (source) => {
      const result = await reinstallPult({
        source,
        destination,
        system,
        activeThreads: "wait",
        keepBackup: false,
        onWaitForThreads: () => {
          if (process.connected) process.send("waiting");
          else process.stdout.write("Waiting for active threads.\n");
        },
      });
      if (result.status !== "installed")
        throw new Error("Update was not applied.");
    });
  });
}

if (process.argv[1] && resolve(process.argv[1]) === self) {
  try {
    await update(process.argv[2]);
  } catch (error) {
    process.stderr.write(`Pult update failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
