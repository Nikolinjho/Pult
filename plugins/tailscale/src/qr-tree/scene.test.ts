import { encode } from "uqr";
import { describe, expect, it } from "vitest";
import {
  assignLeaves,
  buildScene,
  LEAF_FLOATS,
  SOLID_FLOATS,
  SOLID_KIND,
  TARGET_FLOATS,
} from "./scene.js";
import { SEASONS } from "./seasons.js";

const addresses = {
  "адрес в tailnet": "https://mini.tail1234.ts.net",
  "одноразовая ссылка": `https://mini.tail1234.ts.net/remote-auth/sign-in#link=${"aB3_".repeat(11)}`,
  "длинная ссылка": `https://mini.tail1234.ts.net/${"path/".repeat(60)}`,
};

const luminance = (color: Float32Array) => {
  const [r = 0, g = 0, b = 0] = Array.from(color, (value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe.each(SEASONS)("дерево из QR-кода: %s", (season) => {
  it.each(Object.entries(addresses))(
    "складывает листья ровно в тёмные клетки: %s",
    (_name, url) => {
      const matrix = encode(url, { border: 0 }).data;
      const scene = buildScene(season, matrix.length);
      const targets = assignLeaves(scene, matrix);
      const half = (matrix.length - 1) / 2;
      const covered = matrix.map((row) => row.map(() => 0));
      for (let leaf = 0; leaf < scene.leafCount; leaf += 1) {
        const [x = 0, z = 0, size = 0] = targets.subarray(
          leaf * TARGET_FLOATS,
          (leaf + 1) * TARGET_FLOATS,
        );
        if (size === 0) continue;
        const row = covered[z + half];
        if (row) row[x + half] = (row[x + half] ?? 0) + size;
      }
      expect(covered).toEqual(matrix.map((row) => row.map(Number)));
    },
  );

  it("держит контраст между клетками и фоном в режиме кода", () => {
    const matrix = encode(addresses["одноразовая ссылка"], { border: 0 }).data;
    const scene = buildScene(season, matrix.length);
    const targets = assignLeaves(scene, matrix);
    const dark: number[] = [];
    const light: number[] = [];
    for (let leaf = 0; leaf < scene.leafCount; leaf += 1)
      if (targets[leaf * TARGET_FLOATS + 2] === 1)
        dark.push(
          luminance(
            scene.leaves.subarray(
              leaf * LEAF_FLOATS + 16,
              leaf * LEAF_FLOATS + 19,
            ),
          ),
        );
    for (let vertex = 0; vertex < scene.solidVertexCount; vertex += 1) {
      const start = vertex * SOLID_FLOATS;
      const kind = scene.solids[start + 15];
      const color = luminance(scene.solids.subarray(start + 9, start + 12));
      if (kind === SOLID_KIND.finder) dark.push(color);
      if (kind === SOLID_KIND.slab) light.push(color);
    }
    const contrast = (Math.min(...light) + 0.05) / (Math.max(...dark) + 0.05);
    expect(contrast).toBeGreaterThan(4.5);
  });
});
