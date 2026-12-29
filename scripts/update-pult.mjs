import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { backupDatabase } from "./lib/database-backup.mjs";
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
const RELEASE_VERSION = /^\d+\.\d+\.\d+(?:-rc\.\d+)?$/;

function isCandidate(version) {
  return version.includes("-rc.");
}

export function releaseEndpoint(version) {
  const releases = `https://api.github.com/repos/${REPO}/releases`;
  return isCandidate(version)
    ? `${releases}/tags/v${version}`
    : `${releases}/latest`;
}

export function selectReleaseAsset(release, current, expected) {
  if (
    !RELEASE_VERSION.test(expected) ||
    compareSemver(expected, current) <= 0 ||
    release?.tag_name !== `v${expected}` ||
    release.draft !== false ||
    release.prerelease !== isCandidate(expected) ||
    !Array.isArray(release.assets)
  ) {
    throw new Error("Requested update is not an available upgrade.");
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

export function describeProgress(progress) {
  const megabytes = (bytes) => Math.round(bytes / 1e6);
  switch (progress.phase) {
    case "downloading": {
      const percent = Math.floor(
        (progress.receivedBytes / progress.totalBytes) * 100,
      );
      return percent % 10 === 0
        ? `Downloading Pult ${progress.version}: ${percent}% (${megabytes(progress.receivedBytes)} of ${megabytes(progress.totalBytes)} MB)`
        : null;
    }
    case "verifying":
      return "Verifying the download.";
    case "waiting":
      return `Waiting for active threads:\n${progress.threads.map((thread) => `  ${thread.id}  ${thread.title}`).join("\n")}`;
    case "restarting":
      return "Restarting Pult.";
  }
}

function report(progress) {
  if (process.send) {
    if (process.connected) process.send(progress, () => {});
    return;
  }
  const line = describeProgress(progress);
  if (line) process.stdout.write(`${line}\n`);
}

export async function saveVerifiedImage(body, asset, image, onProgress) {
  const hash = createHash("sha256");
  let size = 0;
  let reported = 0;
  onProgress?.(0);
  await pipeline(
    body,
    async function* (source) {
      for await (const chunk of source) {
        size += chunk.length;
        if (size > asset.size) throw new Error("Unexpected DMG size.");
        hash.update(chunk);
        const percent = Math.floor((size / asset.size) * 100);
        if (percent > reported) {
          reported = percent;
          onProgress?.(size);
        }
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

export async function withReleaseBundle(
  current,
  expected,
  install,
  onProgress,
) {
  const response = await fetch(releaseEndpoint(expected), {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Could not check the release.");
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
    await saveVerifiedImage(download.body, asset, image, (receivedBytes) =>
      onProgress({
        phase: "downloading",
        version: expected,
        receivedBytes,
        totalBytes: asset.size,
      }),
    );
    onProgress({ phase: "verifying", version: expected });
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
    const install = async (source) => {
      const result = await reinstallPult({
        source,
        destination,
        system,
        activeThreads: "wait",
        keepBackup: false,
        onWaitForThreads: (busy) =>
          report({
            phase: "waiting",
            version: expected,
            threads: busy.map(({ id, title }) => ({ id, title })),
          }),
        onRestart: () => report({ phase: "restarting", version: expected }),
        beforeSwap: isCandidate(expected)
          ? () =>
              backupDatabase({
                dataDir: join(homedir(), ".local", "share", "pult"),
                version: current,
              })
          : undefined,
      });
      if (result.status !== "installed")
        throw new Error("Update was not applied.");
    };
    await withReleaseBundle(current, expected, install, report);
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
