import { createRandom } from "./random.js";
import { SEASON_LOOKS, type Season, type Tone } from "./seasons.js";

export type Vec3 = [number, number, number];
export type QrMatrix = readonly (readonly boolean[])[];

export const LEAF_FLOATS = 20;
export const TARGET_FLOATS = 3;
export const SOLID_FLOATS = 16;
export const LIGHT_FLOATS = 4;
export const REFERENCE_MODULES = 37;
export const QUIET_MODULES = 4;

const CROWN_LEAVES = 7600;
const CROWN_TOP = 36;
const FINDER = 7;

export const SOLID_KIND = {
  slab: 0,
  tree: 1,
  finder: 2,
  facing: 3,
} as const;
type SolidKind = (typeof SOLID_KIND)[keyof typeof SOLID_KIND];

export interface TreeScene {
  modules: number;
  leafCount: number;
  leaves: Float32Array;
  assignable: Uint8Array;
  solids: Float32Array;
  solidVertexCount: number;
  lights: Float32Array;
  lightCount: number;
}

const hexCache = new Map<string, Vec3>();
export function rgb(hex: string): Vec3 {
  const cached = hexCache.get(hex);
  if (cached) return cached;
  const value = Number.parseInt(hex.slice(1), 16);
  const color: Vec3 = [
    ((value >> 16) & 255) / 255,
    ((value >> 8) & 255) / 255,
    (value & 255) / 255,
  ];
  hexCache.set(hex, color);
  return color;
}

const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [
  a[0] + b[0] * k,
  a[1] + b[1] * k,
  a[2] + b[2] * k,
];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalize = (a: Vec3): Vec3 => {
  const length = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function finderCorners(modules: number): readonly [number, number][] {
  return [
    [0, 0],
    [0, modules - FINDER],
    [modules - FINDER, 0],
  ];
}

interface Leaf {
  position: Vec3;
  size: number;
  normal: Vec3;
  width: number;
  direction: Vec3;
  tone: Tone;
  shade: number;
  assignable: boolean;
}

class LeafWriter {
  readonly values: number[] = [];
  readonly assignable: number[] = [];

  constructor(private readonly random: () => number) {}

  add(leaf: Leaf): void {
    this.values.push(
      ...leaf.position,
      leaf.size,
      ...leaf.normal,
      leaf.width,
      ...leaf.direction,
      this.random(),
      ...rgb(leaf.tone.tree),
      leaf.shade,
      ...rgb(leaf.tone.code),
      clamp01(leaf.position[1] / CROWN_TOP),
    );
    this.assignable.push(leaf.assignable ? 1 : 0);
  }
}

class SolidWriter {
  readonly values: number[] = [];

  triangle(
    a: Vec3,
    b: Vec3,
    c: Vec3,
    tone: Tone,
    anchor: Vec3,
    kind: SolidKind,
    outwardFrom: Vec3,
  ): void {
    let normal = normalize(cross(add(b, a, -1), add(c, a, -1)));
    if (dot(normal, add(a, outwardFrom, -1)) < 0)
      normal = [-normal[0], -normal[1], -normal[2]];
    for (const point of [a, b, c])
      this.values.push(
        ...point,
        ...normal,
        ...rgb(tone.tree),
        ...rgb(tone.code),
        ...anchor,
        kind,
      );
  }

  box(
    center: Vec3,
    half: Vec3,
    tone: Tone,
    anchor: Vec3,
    kind: SolidKind,
    turn = 0,
  ): void {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const corner = (x: number, y: number, z: number): Vec3 => [
      center[0] + x * half[0] * cos + z * half[2] * sin,
      center[1] + y * half[1],
      center[2] - x * half[0] * sin + z * half[2] * cos,
    ];
    const faces: Vec3[][] = [
      [corner(-1, 1, -1), corner(1, 1, -1), corner(1, 1, 1), corner(-1, 1, 1)],
      [
        corner(-1, -1, -1),
        corner(1, -1, -1),
        corner(1, -1, 1),
        corner(-1, -1, 1),
      ],
      [corner(-1, -1, 1), corner(1, -1, 1), corner(1, 1, 1), corner(-1, 1, 1)],
      [
        corner(-1, -1, -1),
        corner(1, -1, -1),
        corner(1, 1, -1),
        corner(-1, 1, -1),
      ],
      [corner(1, -1, -1), corner(1, -1, 1), corner(1, 1, 1), corner(1, 1, -1)],
      [
        corner(-1, -1, -1),
        corner(-1, -1, 1),
        corner(-1, 1, 1),
        corner(-1, 1, -1),
      ],
    ];
    for (const [a, b, c, d] of faces) {
      if (!a || !b || !c || !d) continue;
      this.triangle(a, b, c, tone, anchor, kind, center);
      this.triangle(a, c, d, tone, anchor, kind, center);
    }
  }

  revolve(
    rings: readonly { center: Vec3; radius: number }[],
    sides: number,
    tone: Tone,
    anchor: Vec3,
    ripple = 0,
  ): void {
    const point = (ring: { center: Vec3; radius: number }, side: number) => {
      const angle = (side / sides) * Math.PI * 2;
      const radius = ring.radius * (1 - ripple * (side % 2));
      return add(ring.center, [
        Math.cos(angle) * radius,
        0,
        Math.sin(angle) * radius,
      ]);
    };
    for (let level = 0; level + 1 < rings.length; level += 1) {
      const low = rings[level];
      const high = rings[level + 1];
      if (!low || !high) continue;
      const middle: Vec3 = [
        (low.center[0] + high.center[0]) / 2,
        (low.center[1] + high.center[1]) / 2,
        (low.center[2] + high.center[2]) / 2,
      ];
      for (let side = 0; side < sides; side += 1) {
        const a = point(low, side);
        const b = point(low, side + 1);
        const c = point(high, side + 1);
        const d = point(high, side);
        if (low.radius > 0)
          this.triangle(a, b, c, tone, anchor, SOLID_KIND.tree, middle);
        if (high.radius > 0)
          this.triangle(a, c, d, tone, anchor, SOLID_KIND.tree, middle);
      }
    }
  }

  ball(center: Vec3, radius: number, tone: Tone, squash = 1, ripple = 0): void {
    const rings = [];
    const levels = 6;
    for (let level = 0; level <= levels; level += 1) {
      const angle = (level / levels) * Math.PI - Math.PI / 2;
      rings.push({
        center: add(center, [0, Math.sin(angle) * radius * squash, 0]),
        radius: level === 0 || level === levels ? 0 : Math.cos(angle) * radius,
      });
    }
    this.revolve(rings, ripple > 0 ? 14 : 9, tone, center, ripple);
  }

  star(center: Vec3, radius: number, tone: Tone): void {
    const points: Vec3[] = [];
    for (let index = 0; index < 10; index += 1) {
      const angle = Math.PI / 2 + (index / 10) * Math.PI * 2;
      const reach = index % 2 === 0 ? radius : radius * 0.44;
      points.push(
        add(center, [Math.cos(angle) * reach, Math.sin(angle) * reach, 0]),
      );
    }
    for (const side of [1, -1]) {
      const peak = add(center, [0, 0, side * radius * 0.34]);
      points.forEach((point, index) => {
        const next = points[(index + 1) % points.length];
        if (next)
          this.triangle(
            point,
            next,
            peak,
            tone,
            center,
            SOLID_KIND.facing,
            center,
          );
      });
    }
  }
}

function randomDirection(random: () => number): Vec3 {
  const y = random() * 2 - 1;
  const angle = random() * Math.PI * 2;
  const radius = Math.sqrt(1 - y * y);
  return [Math.cos(angle) * radius, y, Math.sin(angle) * radius];
}

function pick<T>(items: readonly T[], random: () => number): T {
  const item = items[Math.floor(random() * items.length)] ?? items[0];
  if (item === undefined) throw new Error("Expected at least one item");
  return item;
}

function tangentTo(normal: Vec3, wanted: Vec3): Vec3 {
  return normalize(add(wanted, normal, -dot(wanted, normal)));
}

const CONIFER_TIERS = 7;
const CONIFER_LEAVES = 9200;
function coniferTier(tier: number) {
  const t = tier / (CONIFER_TIERS - 1);
  return {
    radius: 13.6 * (1 - t) ** 0.92 + 2.1,
    bottom: 7 + 23.6 * t ** 0.95,
    height: 6.4 - 1.2 * t,
    boughs: Math.round(15 - 8 * t),
    phase: tier * 1.7,
  };
}

function growConifer(
  leaves: LeafWriter,
  tones: readonly Tone[],
  scale: number,
  random: () => number,
): void {
  const tiers = Array.from({ length: CONIFER_TIERS }, (_, tier) =>
    coniferTier(tier),
  );
  const total = tiers.reduce((sum, tier) => sum + tier.radius ** 1.5, 0);
  for (const tier of tiers) {
    const count = Math.round((CONIFER_LEAVES * tier.radius ** 1.5) / total);
    for (let index = 0; index < count; index += 1) {
      const u = random() ** 0.55;
      const angle = random() * Math.PI * 2;
      const bough = Math.cos(angle * tier.boughs + tier.phase);
      const reach = tier.radius * (0.9 + 0.13 * bough * u);
      const radius = reach * (0.12 + 0.88 * u);
      const outward: Vec3 = [Math.cos(angle), 0, Math.sin(angle)];
      const y =
        tier.bottom +
        tier.height * (1 - u ** 1.25) -
        (1 - bough) * 0.3 * u +
        (random() - 0.5) * 0.7;
      const position: Vec3 = [
        outward[0] * radius * scale,
        y * scale,
        outward[2] * radius * scale,
      ];
      const normal = normalize([
        outward[0] * 0.72 + (random() - 0.5) * 0.7,
        0.7,
        outward[2] * 0.72 + (random() - 0.5) * 0.7,
      ]);
      const spread = (random() - 0.5) * 1.5;
      const direction = tangentTo(normal, [
        outward[0] - outward[2] * spread,
        -0.75,
        outward[2] + outward[0] * spread,
      ]);
      const snowy = u > 0.8 && bough > 0.35 && random() < 0.3;
      const tone = snowy
        ? { tree: "#eef5fb", code: "#1c5a41" }
        : pick(tones, random);
      leaves.add({
        position,
        size: (snowy ? 0.95 : 1.25 + random() * 0.85) * scale,
        normal,
        width: snowy ? 0.5 : 0.27 + random() * 0.1,
        direction,
        tone,
        shade: snowy ? 1.02 : 0.42 + 0.66 * u ** 1.9 + (random() - 0.5) * 0.12,
        assignable: !snowy,
      });
    }
  }
}

interface Blob {
  center: Vec3;
  radius: number;
}

function crownBlobs(random: () => number): Blob[] {
  const blobs: Blob[] = [{ center: [0, 21, 0], radius: 8.4 }];
  const ring = (
    count: number,
    distance: number,
    y: number,
    radius: number,
    phase: number,
  ) => {
    for (let index = 0; index < count; index += 1) {
      const angle = phase + (index / count) * Math.PI * 2;
      const reach = distance * (0.92 + random() * 0.18);
      blobs.push({
        center: [
          Math.cos(angle) * reach,
          y + (random() - 0.5) * 3.4,
          Math.sin(angle) * reach,
        ],
        radius: radius * (0.86 + random() * 0.3),
      });
    }
  };
  ring(8, 11.6, 15.6, 4.3, random() * 6);
  ring(7, 9.6, 22, 4.5, random() * 6);
  ring(5, 5.6, 28, 4.3, random() * 6);
  blobs.push({ center: [0.4, 31.2, -0.3], radius: 4.2 });
  return blobs;
}

function growBroadleaf(
  leaves: LeafWriter,
  blobs: readonly Blob[],
  tones: readonly Tone[],
  scale: number,
  random: () => number,
): void {
  const weights = blobs.map((blob) => blob.radius ** 2);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let placed = 0;
  while (placed < CROWN_LEAVES) {
    let target = random() * total;
    let blob = blobs[0];
    for (let index = 0; index < blobs.length; index += 1) {
      target -= weights[index] ?? 0;
      if (target <= 0) {
        blob = blobs[index];
        break;
      }
    }
    if (!blob) return;
    const outward = randomDirection(random);
    const depth = random() ** 2 * 0.22;
    const bump =
      0.07 * Math.sin(outward[0] * 5 + blob.center[0]) +
      0.07 * Math.sin(outward[2] * 6 + outward[1] * 4 + blob.center[2]);
    const point = add(blob.center, outward, blob.radius * (1 - depth + bump));
    const buried = blobs.some(
      (other) =>
        other !== blob &&
        Math.hypot(...add(point, other.center, -1)) < other.radius * 0.86,
    );
    if (buried) continue;
    const normal = normalize(add(outward, randomDirection(random), 0.42));
    const direction = tangentTo(
      normal,
      add(randomDirection(random), [0, -0.55, 0]),
    );
    const rise = clamp01((point[1] - 10) / 23);
    leaves.add({
      position: [point[0] * scale, point[1] * scale, point[2] * scale],
      size: (1.2 + random() * 0.7) * scale,
      normal,
      width: 0.62 + random() * 0.2,
      direction,
      tone: pick(tones, random),
      shade:
        (0.5 + 0.36 * clamp01(outward[1] * 0.7 + 0.45) + 0.2 * rise) *
        (1 - depth * 1.3),
      assignable: true,
    });
    placed += 1;
  }
}

function plantFinders(
  leaves: LeafWriter,
  solids: SolidWriter,
  season: Season,
  modules: number,
  random: () => number,
): void {
  const look = SEASON_LOOKS[season];
  const half = (modules - 1) / 2;
  finderCorners(modules).forEach(([row, column], corner) => {
    for (let r = 0; r < FINDER; r += 1) {
      for (let c = 0; c < FINDER; c += 1) {
        const ring = r === 0 || c === 0 || r === 6 || c === 6;
        const bed = r > 1 && r < 5 && c > 1 && c < 5;
        if (!ring && !bed) continue;
        const flowers = bed && season === "spring";
        const perCell = ring || flowers ? 13 : 1;
        for (let index = 0; index < perCell; index += 1) {
          const rise = random();
          const top = flowers ? 2.6 - Math.hypot(r - 3, c - 3) * 0.7 : 1.9;
          const outward = randomDirection(random);
          const normal = normalize([
            outward[0] * 0.8,
            0.35 + rise,
            outward[2] * 0.8,
          ]);
          leaves.add({
            position: [
              column + c - half + (random() - 0.5) * 0.9,
              0.15 + rise * top,
              row + r - half + (random() - 0.5) * 0.9,
            ],
            size: ring || flowers ? 0.85 + random() * 0.45 : 0.02,
            normal,
            width: season === "winter" ? 0.4 : 0.66,
            direction: tangentTo(normal, outward),
            tone: bed ? look.bed : pick(look.hedge, random),
            shade: 0.6 + 0.42 * rise,
            assignable: true,
          });
        }
      }
    }
    const x = column + 3 - half;
    const z = row + 3 - half;
    if (season === "winter") {
      const tones: readonly [Tone, Tone][] = [
        [look.bed, { tree: "#f7d774", code: "#70501c" }],
        [
          { tree: "#3f66c8", code: "#28438c" },
          { tree: "#dbe7f8", code: "#4b5c80" },
        ],
        [
          { tree: "#e2a334", code: "#8a5510" },
          { tree: "#c93348", code: "#93233a" },
        ],
      ];
      const [paper, ribbon] = tones[corner] ?? [look.bed, look.bed];
      gift(solids, [x, 0, z], 1.5, 2.9, paper, ribbon, SOLID_KIND.finder);
    }
    if (season === "summer") {
      solids.box(
        [x, 0.22, z],
        [1.5, 0.22, 1.5],
        look.bed,
        [x, 0, z],
        SOLID_KIND.finder,
      );
    }
    if (season === "autumn") {
      solids.ball([x, 1.15, z], 1.65, look.bed, 0.76, 0.12);
      solids.box(
        [x, 2.7, z],
        [0.18, 0.45, 0.18],
        { tree: "#6d7a37", code: "#6d7a37" },
        [x, 1.15, z],
        SOLID_KIND.tree,
      );
    }
  });
}

function gift(
  solids: SolidWriter,
  at: Vec3,
  half: number,
  height: number,
  paper: Tone,
  ribbon: Tone,
  kind: SolidKind,
  turn = 0,
): void {
  const middle = height / 2;
  const strip = half * 0.2;
  solids.box(
    add(at, [0, middle, 0]),
    [half, middle, half],
    paper,
    at,
    kind,
    turn,
  );
  const grow = kind === SOLID_KIND.finder ? 0 : 0.03;
  solids.box(
    add(at, [0, middle + 0.05, 0]),
    [strip, middle, half + grow],
    ribbon,
    at,
    kind,
    turn,
  );
  solids.box(
    add(at, [0, middle + 0.05, 0]),
    [half + grow, middle, strip],
    ribbon,
    at,
    kind,
    turn,
  );
  for (const side of [-1, 1])
    solids.box(
      add(at, [
        side * half * 0.3 * Math.cos(0.7 + turn),
        height + half * 0.18,
        -side * half * 0.3 * Math.sin(0.7 + turn),
      ]),
      [half * 0.3, half * 0.16, half * 0.14],
      ribbon,
      at,
      kind,
      0.7 + turn,
    );
}

function plantTrunk(
  solids: SolidWriter,
  season: Season,
  scale: number,
  blobs: readonly Blob[],
): void {
  const color = SEASON_LOOKS[season].trunk;
  const tone = { tree: color, code: color };
  const base: Vec3 = [0, 0, 0];
  const at = (x: number, y: number, z: number, radius: number) => ({
    center: [x * scale, y * scale, z * scale] as Vec3,
    radius: radius * scale,
  });
  if (season === "winter") {
    solids.revolve([at(0, 0, 0, 1.7), at(0, 9, 0, 1.2)], 9, tone, base);
    return;
  }
  solids.revolve(
    [
      at(0, 0, 0, 2.3),
      at(0.1, 1.4, 0, 1.55),
      at(0.3, 7, 0.2, 1.25),
      at(0, 13, 0, 1.15),
      at(0, 20, 0, 0.7),
    ],
    9,
    tone,
    base,
  );
  for (const blob of blobs.slice(1, 8)) {
    const [x, y, z] = blob.center;
    solids.revolve(
      [
        at(0.1, 8.4, 0.1, 0.62),
        at(x * 0.5, y * 0.72, z * 0.5, 0.46),
        at(x * 0.85, y * 0.95, z * 0.85, 0.24),
      ],
      6,
      tone,
      base,
    );
  }
}

function decorate(
  solids: SolidWriter,
  lights: number[],
  season: Season,
  scale: number,
  blobs: readonly Blob[],
  random: () => number,
): void {
  if (season === "winter") {
    const colors = [
      "#d8344a",
      "#f0b23a",
      "#3e68d0",
      "#8a4fc4",
      "#2fa7b8",
      "#e85d8a",
    ];
    for (let tier = 0; tier < CONIFER_TIERS - 1; tier += 1) {
      const shape = coniferTier(tier);
      const count = Math.max(3, Math.round(8 - tier * 0.75));
      for (let index = 0; index < count; index += 1) {
        const angle =
          tier * 0.9 + ((index + random() * 0.35) / count) * Math.PI * 2;
        const color = colors[(index * 2 + tier) % colors.length] ?? "#d8344a";
        const reach = shape.radius * 0.98;
        solids.ball(
          [
            Math.cos(angle) * reach * scale,
            (shape.bottom + 0.1) * scale,
            Math.sin(angle) * reach * scale,
          ],
          (0.86 + random() * 0.22) * scale,
          { tree: color, code: color },
        );
      }
      const bulbs = Math.round(shape.radius * 1.35);
      for (let index = 0; index < bulbs; index += 1) {
        const angle = tier + (index / bulbs) * Math.PI * 2;
        const swag = Math.abs(Math.sin((index / bulbs) * Math.PI * 5));
        const reach = shape.radius * 0.9;
        lights.push(
          Math.cos(angle) * reach * scale,
          (shape.bottom + shape.height * 0.3 - swag * 1.1 + 1.1) * scale,
          Math.sin(angle) * reach * scale,
          random(),
        );
      }
    }
    solids.star([0, 37.4 * scale, 0], 2.7 * scale, {
      tree: "#ffcf3f",
      code: "#ffcf3f",
    });
    const spots: readonly [number, number, number, string, string][] = [
      [5.5, 8.6, 1.15, "#e85d8a", "#fff0c9"],
      [-1.6, 10.6, 0.95, "#2fa7b8", "#fdf4e0"],
      [-7, 7.2, 1.2, "#7b57c8", "#f7d774"],
      [9.6, 4.2, 0.9, "#f0b23a", "#c93348"],
    ];
    spots.forEach(([x, z, half, paper, ribbon], index) =>
      gift(
        solids,
        [x * scale, 0, z * scale],
        half * scale,
        half * 1.7 * scale,
        { tree: paper, code: paper },
        { tree: ribbon, code: ribbon },
        SOLID_KIND.tree,
        index * 0.5 + 0.2,
      ),
    );
    return;
  }
  if (season === "summer") {
    for (let index = 0; index < 34; index += 1) {
      const blob = blobs[1 + (index % (blobs.length - 1))];
      if (!blob) continue;
      const outward = normalize([
        blob.center[0] + (random() - 0.5) * 9,
        (random() - 0.55) * 8,
        blob.center[2] + (random() - 0.5) * 9,
      ]);
      const point = add(blob.center, outward, blob.radius * 1.02);
      solids.ball(
        [point[0] * scale, point[1] * scale, point[2] * scale],
        0.72 * scale,
        { tree: "#e0402f", code: "#e0402f" },
        0.94,
      );
    }
  }
}

function scatterGround(
  leaves: LeafWriter,
  season: Season,
  modules: number,
  scale: number,
  random: () => number,
): void {
  const look = SEASON_LOOKS[season];
  const half = modules / 2;
  const corners = finderCorners(modules);
  const count = { spring: 420, summer: 520, autumn: 560, winter: 150 }[season];
  for (let index = 0; index < count; index += 1) {
    const x = (random() - 0.5) * (modules - 1);
    const z = (random() - 0.5) * (modules - 1);
    const inFinder = corners.some(
      ([row, column]) =>
        z + half > row - 0.4 &&
        z + half < row + FINDER + 0.4 &&
        x + half > column - 0.4 &&
        x + half < column + FINDER + 0.4,
    );
    if (inFinder) continue;
    const grass =
      season === "summer" || (season === "spring" && index % 3 === 0);
    const wobble = randomDirection(random);
    const normal = grass
      ? normalize([wobble[0], 0.35, wobble[2]])
      : normalize([wobble[0] * 0.25, 1, wobble[2] * 0.25]);
    leaves.add({
      position: [x, grass ? 0.05 : 0.1 + random() * 0.08, z],
      size: (season === "autumn" ? 1.25 : grass ? 1.1 : 0.8) * scale,
      normal,
      width: grass ? 0.3 : 0.62,
      direction: tangentTo(normal, grass ? [0, 1, 0] : wobble),
      tone: pick(
        season === "spring"
          ? [look.ground[grass ? 1 : 0] ?? look.bed]
          : look.ground,
        random,
      ),
      shade: 0.96,
      assignable: true,
    });
  }
}

export function buildScene(season: Season, modules: number): TreeScene {
  const random = createRandom(
    { spring: 11, summer: 23, autumn: 37, winter: 53 }[season],
  );
  const look = SEASON_LOOKS[season];
  const scale = modules / REFERENCE_MODULES;
  const leaves = new LeafWriter(random);
  const solids = new SolidWriter();
  const lights: number[] = [];
  const blobs = season === "winter" ? [] : crownBlobs(random);

  solids.box(
    [0, -0.8, 0],
    [modules / 2, 0.8, modules / 2],
    { tree: look.slabTop, code: "#fdfcf9" },
    [0, 0, 0],
    SOLID_KIND.slab,
  );
  plantFinders(leaves, solids, season, modules, random);
  plantTrunk(solids, season, scale, blobs);
  scatterGround(leaves, season, modules, scale, random);
  if (season === "winter") growConifer(leaves, look.crown, scale, random);
  else growBroadleaf(leaves, blobs, look.crown, scale, random);
  decorate(solids, lights, season, scale, blobs, random);

  return {
    modules,
    leafCount: leaves.assignable.length,
    leaves: new Float32Array(leaves.values),
    assignable: new Uint8Array(leaves.assignable),
    solids: new Float32Array(solids.values),
    solidVertexCount: solids.values.length / SOLID_FLOATS,
    lights: new Float32Array(lights),
    lightCount: lights.length / LIGHT_FLOATS,
  };
}

export function assignLeaves(scene: TreeScene, matrix: QrMatrix): Float32Array {
  const { modules, leafCount, leaves, assignable } = scene;
  if (matrix.length !== modules)
    throw new Error("The scene was built for a different QR code size");
  const half = (modules - 1) / 2;
  const cellOf = (value: number) =>
    Math.min(modules - 1, Math.max(0, Math.round(value + half)));
  const buckets = Array.from({ length: modules * modules }, (): number[] => []);
  for (let leaf = 0; leaf < leafCount; leaf += 1) {
    if (assignable[leaf] === 0) continue;
    const column = cellOf(leaves[leaf * LEAF_FLOATS] ?? 0);
    const row = cellOf(leaves[leaf * LEAF_FLOATS + 2] ?? 0);
    buckets[row * modules + column]?.push(leaf);
  }
  const nearest = <T>(
    row: number,
    column: number,
    find: (row: number, column: number) => T | undefined,
  ): T | undefined => {
    for (let ring = 0; ring < modules; ring += 1) {
      for (let r = row - ring; r <= row + ring; r += 1) {
        const edge = Math.abs(r - row) === ring;
        for (
          let c = column - ring;
          c <= column + ring;
          c += edge ? 1 : 2 * ring
        ) {
          if (r >= 0 && c >= 0 && r < modules && c < modules) {
            const found = find(r, c);
            if (found !== undefined) return found;
          }
          if (ring === 0) break;
        }
      }
    }
    return undefined;
  };

  const targets = new Float32Array(leafCount * TARGET_FLOATS);
  const used = new Uint8Array(leafCount);
  const place = (leaf: number, row: number, column: number, size: number) => {
    targets[leaf * TARGET_FLOATS] = column - half;
    targets[leaf * TARGET_FLOATS + 1] = row - half;
    targets[leaf * TARGET_FLOATS + 2] = size;
  };
  const missing: [number, number][] = [];
  for (let row = 0; row < modules; row += 1)
    for (let column = 0; column < modules; column += 1) {
      if (!matrix[row]?.[column]) continue;
      const leaf = buckets[row * modules + column]?.pop();
      if (leaf === undefined) {
        missing.push([row, column]);
        continue;
      }
      used[leaf] = 1;
      place(leaf, row, column, 1);
    }
  for (const [row, column] of missing) {
    const leaf = nearest(row, column, (r, c) =>
      buckets[r * modules + c]?.pop(),
    );
    if (leaf === undefined)
      throw new Error("Not enough leaves for the QR code");
    used[leaf] = 1;
    place(leaf, row, column, 1);
  }
  for (let leaf = 0; leaf < leafCount; leaf += 1) {
    if (used[leaf] === 1) continue;
    const column = cellOf(leaves[leaf * LEAF_FLOATS] ?? 0);
    const row = cellOf(leaves[leaf * LEAF_FLOATS + 2] ?? 0);
    const cell = nearest(row, column, (r, c) =>
      matrix[r]?.[c] ? ([r, c] as const) : undefined,
    );
    if (cell) place(leaf, cell[0], cell[1], 0);
  }
  return targets;
}
