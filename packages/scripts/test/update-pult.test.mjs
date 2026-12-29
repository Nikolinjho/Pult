import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { expect, it, onTestFinished } from "vitest";
import {
  describeProgress,
  releaseEndpoint,
  selectReleaseAsset,
  saveVerifiedImage,
} from "../../../scripts/update-pult.mjs";

const data = Buffer.from("image");
const asset = {
  name: "Pult-1.1.0-arm64.dmg",
  size: data.length,
  digest: "sha256:" + createHash("sha256").update(data).digest("hex"),
  state: "uploaded",
};
const release = {
  draft: false,
  prerelease: false,
  tag_name: "v1.1.0",
  assets: [asset],
};

it.each([
  { draft: true },
  { prerelease: true },
  { tag_name: "v1.1.1" },
  { assets: [] },
  { assets: [{ ...asset, name: "unrelated.dmg" }] },
  { assets: [{ ...asset, digest: null }] },
  { assets: [{ ...asset, state: "open" }] },
  { assets: [{ ...asset, size: 3 * 1024 ** 3 }] },
])("не устанавливает неподходящий релиз %j", (overrides) => {
  expect(() =>
    selectReleaseAsset({ ...release, ...overrides }, "1.0.0", "1.1.0"),
  ).toThrow();
});
it.each(["1.1.0", "2.0.0"])(
  "не переустанавливает и не понижает версию %s",
  (current) => {
    expect(() => selectReleaseAsset(release, current, "1.1.0")).toThrow();
  },
);
it("выбирает образ из официального релиза и проверяет его до монтирования", async () => {
  const selected = selectReleaseAsset(
    {
      ...release,
      assets: [
        { ...asset, browser_download_url: "https://example.invalid/other" },
      ],
    },
    "1.0.0",
    "1.1.0",
  );
  expect(selected.url).toMatch(
    /^https:\/\/github\.com\/.+\/releases\/download\/v1\.1\.0\/Pult-1\.1\.0-arm64\.dmg$/,
  );
  const dir = await mkdtemp(join(tmpdir(), "update-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const output = join(dir, "valid");
  const received = [];
  await saveVerifiedImage(
    Readable.from([data.subarray(0, 2), data.subarray(2)]),
    selected,
    output,
    (bytes) => received.push(bytes),
  );
  expect(received).toEqual([0, 2, data.length]);
  expect(await readFile(output)).toEqual(data);
  for (const bad of ["incomplete", "bad", "wrong"]) {
    await expect(
      saveVerifiedImage(
        Readable.from([Buffer.from(bad)]),
        selected,
        join(dir, bad),
      ),
    ).rejects.toThrow();
  }
});
it("ставит RC только из релиза с пометкой Pre-release", () => {
  const candidate = {
    ...release,
    prerelease: true,
    tag_name: "v1.1.0-rc.2",
    assets: [{ ...asset, name: "Pult-1.1.0-rc.2-arm64.dmg" }],
  };
  const select = (overrides, current = "1.0.0", version = "1.1.0-rc.2") =>
    selectReleaseAsset({ ...candidate, ...overrides }, current, version);
  expect(select({}).url).toMatch(
    /v1\.1\.0-rc\.2\/Pult-1\.1\.0-rc\.2-arm64\.dmg$/,
  );
  expect(select({}, "1.1.0-rc.1").size).toBe(asset.size);
  expect(() => select({ prerelease: false })).toThrow();
  expect(() => select({}, "1.1.0")).toThrow();
  expect(() =>
    select({ tag_name: "v1.1.0-beta.1" }, "1.0.0", "1.1.0-beta.1"),
  ).toThrow();
  expect(selectReleaseAsset(release, "1.1.0-rc.2", "1.1.0").size).toBe(
    asset.size,
  );
  expect(releaseEndpoint("1.1.0")).toMatch(/\/releases\/latest$/);
  expect(releaseEndpoint("1.1.0-rc.2")).toMatch(
    /\/releases\/tags\/v1\.1\.0-rc\.2$/,
  );
});
it("в терминале печатает загрузку через каждые 10% и называет треды, которых ждёт", () => {
  const downloading = (receivedBytes) =>
    describeProgress({
      phase: "downloading",
      version: "1.1.0",
      receivedBytes,
      totalBytes: 200e6,
    });
  expect(downloading(40e6)).toBe("Downloading Pult 1.1.0: 20% (40 of 200 MB)");
  expect(downloading(42e6)).toBeNull();
  expect(
    describeProgress({
      phase: "waiting",
      version: "1.1.0",
      threads: [{ id: "thr_alpha", title: "Alpha" }],
    }),
  ).toBe("Waiting for active threads:\n  thr_alpha  Alpha");
});
