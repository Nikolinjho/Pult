import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { expect, it, onTestFinished } from "vitest";
import {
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
  await saveVerifiedImage(Readable.from([data]), selected, output);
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
