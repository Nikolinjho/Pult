import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "theme.css"),
  "utf8",
);
function modeBlock(scheme: "light" | "dark", source = css): string {
  const at = source.indexOf(`color-scheme: ${scheme};`);
  if (at === -1) throw new Error(`no ${scheme} block in theme.css`);
  return source.slice(source.lastIndexOf("{", at) + 1, source.indexOf("}", at));
}

function rampSteps(block: string): Map<string, number> {
  const re =
    /--([a-z-]+):\s*color-mix\(\s*in okl(?:ch|ab),\s*var\(--ink\) (?:calc\()?([\d.]+)%(?: \* var\(--pult-contrast, 1\)\))?,\s*(?:var\(--canvas\)|transparent)\s*\);/g;
  const steps = new Map<string, number>();
  for (const match of block.matchAll(re)) {
    steps.set(match[1], Number(match[2]));
  }
  return steps;
}

const REQUIRED_RAMP_TOKENS = [
  "secondary",
  "accent",
  "muted",
  "state-hover",
  "state-active",
  "border",
  "border-hairline",
  "border-seam",
  "input",
  "sidebar",
  "sidebar-accent",
  "sidebar-border",
] as const;

const MODES = ["light", "dark"] as const;

interface OklchColor {
  lightness: number;
  chroma: number;
  hueDegrees: number;
}

interface LinearRgb {
  blue: number;
  green: number;
  red: number;
}

function variableValue(block: string, token: string): string {
  const re = new RegExp(`--${token}:\\s*([^;]+);`);
  const match = block.match(re);
  const value = match?.[1];
  if (value === undefined) {
    throw new Error(`--${token} not defined`);
  }
  return value.trim();
}

function parseOklch(value: string): OklchColor {
  const match = value.match(/^oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)$/);
  const lightness = match?.[1];
  const chroma = match?.[2];
  const hueDegrees = match?.[3];
  if (
    lightness === undefined ||
    chroma === undefined ||
    hueDegrees === undefined
  ) {
    throw new Error(`expected oklch() value, got ${value}`);
  }
  return {
    lightness: Number(lightness),
    chroma: Number(chroma),
    hueDegrees: Number(hueDegrees),
  };
}

function oklchToLinearRgb(color: OklchColor): LinearRgb {
  const hueRadians = (color.hueDegrees * Math.PI) / 180;
  const a = color.chroma * Math.cos(hueRadians);
  const b = color.chroma * Math.sin(hueRadians);

  const l = color.lightness + 0.3963377774 * a + 0.2158037573 * b;
  const m = color.lightness - 0.1055613458 * a - 0.0638541728 * b;
  const s = color.lightness - 0.0894841775 * a - 1.291485548 * b;

  const l3 = l * l * l;
  const m3 = m * m * m;
  const s3 = s * s * s;

  return {
    red: 4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    green: -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    blue: -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  };
}

function relativeLuminance(color: OklchColor): number {
  const rgb = oklchToLinearRgb(color);
  return 0.2126 * rgb.red + 0.7152 * rgb.green + 0.0722 * rgb.blue;
}

function contrastRatio(foreground: OklchColor, background: OklchColor): number {
  const foregroundLuminance = relativeLuminance(foreground);
  const backgroundLuminance = relativeLuminance(background);
  const lighter = Math.max(foregroundLuminance, backgroundLuminance);
  const darker = Math.min(foregroundLuminance, backgroundLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("theme.css neutral ramp", () => {
  it("keeps touch sidebar titles stable under hover and open action states", () => {
    const mobileRules = css.slice(css.indexOf("@media (hover: none)"));

    expect(mobileRules).toMatch(
      /\.pult-sidebar-hover-actions-row:is\(:hover, :has\(:focus-visible\)\)\s+\.pult-sidebar-hover-actions-inset,\s+\.pult-sidebar-hover-actions-row:has\(\s+\.pult-sidebar-hover-actions\[data-sidebar-hover-actions-open="true"\]\s+\)\s+\.pult-sidebar-hover-actions-inset\s*\{\s*padding-right:\s*0;/,
    );
  });

  it("backs selected sticky sidebar rows with an opaque sidebar layer", () => {
    const rule = css.match(
      /\[data-sidebar-sticky-tier\]\.pult-sidebar-selected-row\s*\{([^}]*)\}/s,
    )?.[1];

    expect(rule).toContain(
      "linear-gradient(var(--state-active), var(--state-active))",
    );
    expect(rule).toContain("linear-gradient(var(--sidebar), var(--sidebar))");
  });

  it("backs accent-tinted sticky sidebar rows with an opaque sidebar layer", () => {
    const rule = css.match(
      /\[data-sidebar-sticky-tier\]\.pult-sidebar-accent-row:is\([^{]+\)\s*\{([^}]*)\}/s,
    )?.[1];

    expect(rule).toContain(
      "linear-gradient(var(--sidebar-accent), var(--sidebar-accent))",
    );
    expect(rule).toContain("linear-gradient(var(--sidebar), var(--sidebar))");
  });

  it("caps the scrollport strip above pinned sidebar rows", () => {
    const rule = css
      .replace(/\s+/g, " ")
      .match(/\[data-sidebar-sticky-stack\]::before \{([^}]*)\}/)?.[1];

    expect(rule).toContain("position: sticky");
    expect(rule).toContain("top: 0");
    expect(rule).toContain("background-color: var(--sidebar)");
    expect(rule).toContain(
      "height: var(--pult-sidebar-sticky-stack-padding-top)",
    );
    expect(rule).toContain(
      "margin-top: calc(-1 * var(--pult-sidebar-sticky-stack-padding-top))",
    );
  });

  it("keeps the scrollport cap below label controls but above project rows", () => {
    const cap = Number(
      css.match(
        /\[data-sidebar-sticky-stack\]::before\s*\{[^}]*z-index:\s*(\d+)/,
      )?.[1],
    );
    const tier = (name: string) =>
      Number(
        css.match(
          new RegExp(
            `\\[data-sidebar-sticky-tier="${name}"\\]\\s*\\{[^}]*--pult-sidebar-sticky-tier-z-index:\\s*(\\d+)`,
          ),
        )?.[1],
      );

    expect(cap).toBeLessThan(tier("label"));
    expect(cap).toBeGreaterThan(tier("project"));
  });

  it("collapses the label slot when a section header is not sticky", () => {
    const compact = css.replace(/\s+/g, " ");
    const declarations = (selector: string): string | undefined =>
      compact.match(new RegExp(`${selector} \\{([^}]*)\\}`))?.[1];

    expect(
      declarations(
        '\\[data-sidebar-sticky-stack\\] \\[data-sidebar-sticky-header="false"\\]',
      ),
    ).toContain(
      "--pult-sidebar-sticky-project-top: var(--pult-sidebar-sticky-stack-padding-top)",
    );
    expect(
      declarations(
        "\\[data-sidebar-sticky-stack\\] \\[data-sidebar-sticky-section\\]",
      ),
    ).toContain(
      "--pult-sidebar-sticky-parent-base-top: var(--pult-sidebar-sticky-project-top)",
    );
  });

  it("resolves the open-in-split thread tint to an opaque sidebar color", () => {
    const rule = css.match(
      /\.pult-sidebar-open-in-split-row\s*\{([^}]*)\}/s,
    )?.[1];

    expect(rule).toContain("color-mix(");
    expect(rule).toContain("in oklch");
    expect(rule).toContain("var(--sidebar-accent) 50%");
    expect(rule).toContain("var(--sidebar)");
    expect(rule).not.toContain("transparent");

    const stickyRule = css.match(
      /\[data-sidebar-sticky-tier\]\.pult-sidebar-open-in-split-row\s*\{([^}]*)\}/s,
    )?.[1];
    expect(stickyRule).toContain("background-image: linear-gradient(");
    expect(
      stickyRule?.match(/var\(--pult-sidebar-open-in-split-background\)/g),
    ).toHaveLength(2);
  });

  for (const mode of MODES) {
    describe(mode, () => {
      const block = modeBlock(mode);
      const steps = rampSteps(block);
      const step = (token: string): number => {
        const value = steps.get(token);
        if (value === undefined) throw new Error(`--${token} not derived`);
        return value;
      };

      it("defines the canvas and ink anchors", () => {
        expect(block).toMatch(/--canvas:\s*oklch\(/);
        expect(block).toMatch(/--ink:\s*oklch\(/);
      });

      it("derives every neutral-ramp token from the anchors", () => {
        for (const token of REQUIRED_RAMP_TOKENS) {
          expect(
            steps.has(token),
            `--${token} must derive from var(--ink)/var(--canvas), not a literal`,
          ).toBe(true);
        }
      });

      it("uses one seam value for every app-shell boundary", () => {
        expect(block).toMatch(
          /--border-seam-vertical:\s*var\(--border-seam\);/,
        );
      });

      it("keeps card and popover flush with the background", () => {
        expect(steps.has("card")).toBe(false);
        expect(steps.has("popover")).toBe(false);
        expect(block).toMatch(/--card:\s*var\(--canvas\);/);
        expect(block).toMatch(/--popover:\s*var\(--canvas\);/);
      });

      it("orders fills below borders below input", () => {
        for (const fill of ["secondary", "accent", "muted", "state-hover"]) {
          expect(step(fill)).toBeLessThan(step("border"));
        }
        expect(step("border")).toBeLessThanOrEqual(step("input"));
      });

      it("makes the pressed/selected fill stronger than hover", () => {
        expect(step("state-active")).toBeGreaterThan(step("state-hover"));
        expect(step("sidebar-accent")).toBeGreaterThan(step("sidebar"));
      });

      it("keeps the sidebar a quiet chrome lift below the fills", () => {
        expect(step("sidebar")).toBeLessThan(step("secondary"));
      });
    });
  }

  it("масштабирует каждую ступень нейтральной шкалы настройкой контраста", () => {
    for (const mode of MODES) {
      const block = modeBlock(mode);
      for (const token of REQUIRED_RAMP_TOKENS) {
        expect(
          block,
          `--${token} in ${mode} must scale with --pult-contrast`,
        ).toMatch(
          new RegExp(
            `--${token}:\\s*color-mix\\([^;]*calc\\([\\d.]+% \\* var\\(--pult-contrast, 1\\)\\)`,
          ),
        );
      }
    }
  });

  it("defines the same ramp tokens in light and dark", () => {
    const light = [...rampSteps(modeBlock("light")).keys()].sort();
    const dark = [...rampSteps(modeBlock("dark")).keys()].sort();
    expect(light).toEqual(dark);
  });

  it("derives translucent (transparent-mixed) tokens in oklab, not oklch", () => {
    const offenders = [
      ...css.matchAll(/color-mix\(\s*in oklch\b[^;]*?\btransparent\b/g),
    ].map((match) => match[0].replace(/\s+/g, " "));
    expect(offenders).toEqual([]);
  });
});

describe("theme.css Cadence text tokens", () => {
  it("registers Cadence color and type utilities with Tailwind", () => {
    expect(css).toMatch(
      /--color-readback-foreground:\s*var\(--readback-foreground\);/,
    );
    expect(css).toMatch(/--color-timeline-accent:\s*var\(--timeline-accent\);/);
    expect(css).toMatch(
      /--color-destructive-text:\s*var\(--destructive-text\);/,
    );
    expect(css).toMatch(/--text-2xs:\s*0\.625rem;/);
    expect(css).toMatch(/--text-2xs--line-height:\s*0\.875rem;/);
  });

  for (const mode of MODES) {
    it(`keeps ${mode} Cadence text tokens above the AA text floor`, () => {
      const block = modeBlock(mode);
      const canvas = parseOklch(variableValue(block, "canvas"));
      const readbackForeground = parseOklch(
        variableValue(block, "readback-foreground"),
      );
      const timelineAccent = parseOklch(
        variableValue(block, "timeline-accent"),
      );
      const destructiveText = parseOklch(
        variableValue(block, "destructive-text"),
      );

      expect(contrastRatio(readbackForeground, canvas)).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrastRatio(timelineAccent, canvas)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(destructiveText, canvas)).toBeGreaterThanOrEqual(
        4.5,
      );
    });
  }
});

const WEB_CSS = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    "../../../../web/src/components/ui/theme.css",
  ),
  "utf8",
);

function inkStepColor(block: string, token: string): OklchColor {
  const percent = variableValue(block, token).match(
    /var\(--ink\)\s+(?:calc\()?([\d.]+)%/,
  )?.[1];
  if (percent === undefined) throw new Error(`--${token} is not an ink step`);
  const canvas = parseOklch(variableValue(block, "canvas"));
  const ink = parseOklch(variableValue(block, "ink"));
  const share = Number(percent) / 100;
  return {
    lightness: ink.lightness * share + canvas.lightness * (1 - share),
    chroma: 0,
    hueDegrees: 0,
  };
}

describe("theme.css field borders and muted text", () => {
  for (const [name, source] of [
    ["app", css],
    ["web", WEB_CSS],
  ] as const) {
    for (const mode of MODES) {
      it(`${name} ${mode}: держит границу поля не ниже 3:1 к холсту`, () => {
        const block = modeBlock(mode, source);

        expect(
          contrastRatio(
            inkStepColor(block, "input"),
            parseOklch(variableValue(block, "canvas")),
          ),
        ).toBeGreaterThanOrEqual(3);
      });
    }
  }

  for (const mode of MODES) {
    it(`${mode}: держит приглушённый текст не ниже 4.5:1 на холсте и сайдбаре`, () => {
      const block = modeBlock(mode);
      for (const surface of [
        parseOklch(variableValue(block, "canvas")),
        inkStepColor(block, "sidebar"),
      ]) {
        for (const token of ["muted-foreground", "subtle-foreground"]) {
          expect(
            contrastRatio(parseOklch(variableValue(block, token)), surface),
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }
});

function encodeChannel(linear: number): number {
  const value = Math.min(1, Math.max(0, linear));
  return value <= 0.0031308
    ? 12.92 * value
    : 1.055 * value ** (1 / 2.4) - 0.055;
}

function decodeChannel(encoded: number): number {
  return encoded <= 0.04045
    ? encoded / 12.92
    : ((encoded + 0.055) / 1.055) ** 2.4;
}

type ScreenColor = readonly [number, number, number];

function screenColor(block: string, token: string): ScreenColor {
  const { red, green, blue } = oklchToLinearRgb(
    parseOklch(variableValue(block, token)),
  );
  return [encodeChannel(red), encodeChannel(green), encodeChannel(blue)];
}

function paintOver(
  block: string,
  token: string,
  source: "ink" | "destructive",
  backdrop: ScreenColor,
  contrast = 1,
): ScreenColor {
  const percent = variableValue(block, token).match(
    new RegExp(
      `var\\(--${source}\\)\\s+(?:calc\\()?([\\d.]+)%[^;]*,\\s*transparent`,
    ),
  )?.[1];
  if (percent === undefined) {
    throw new Error(`--${token} is not a translucent ${source} step`);
  }
  const alpha = (Number(percent) / 100) * contrast;
  const [red, green, blue] = screenColor(block, source);
  const mix = (paint: number, below: number) =>
    paint * alpha + below * (1 - alpha);
  return [
    mix(red, backdrop[0]),
    mix(green, backdrop[1]),
    mix(blue, backdrop[2]),
  ];
}

function screenContrast(first: ScreenColor, second: ScreenColor): number {
  const luminance = ([red, green, blue]: ScreenColor) =>
    0.2126 * decodeChannel(red) +
    0.7152 * decodeChannel(green) +
    0.0722 * decodeChannel(blue);
  const [darker, lighter] = [luminance(first), luminance(second)].sort(
    (left, right) => left - right,
  );
  return (lighter + 0.05) / (darker + 0.05);
}

describe("theme.css error text on error surfaces", () => {
  for (const mode of MODES) {
    for (const contrast of [1, 1.5]) {
      it(`${mode}, контраст ${contrast}: держит текст ошибки не ниже 4.5:1 на холсте и внутри карточек`, () => {
        const block = modeBlock(mode);
        const canvas = screenColor(block, "canvas");
        const text = screenColor(block, "destructive-text");
        for (const backdrop of [
          canvas,
          paintOver(block, "surface-raised", "ink", canvas, contrast),
          paintOver(block, "surface-recessed", "ink", canvas, contrast),
        ]) {
          expect(
            screenContrast(
              text,
              paintOver(block, "surface-destructive", "destructive", backdrop),
            ),
          ).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }
});

describe("theme.css terminal font token", () => {
  it("provides the existing terminal font stack as the default", () => {
    const fontFamily = variableValue(modeBlock("light"), "font-terminal");

    expect(fontFamily).toContain('"JetBrainsMono Nerd Font Mono"');
    expect(fontFamily).toContain('"Courier New", monospace');
  });
});

describe("theme.css semantic update surfaces", () => {
  it("registers the attention surface utility with Tailwind", () => {
    expect(css).toMatch(
      /--color-surface-attention:\s*var\(--surface-attention\);/,
    );
  });

  for (const mode of MODES) {
    it(`derives the ${mode} attention surface from the semantic color in a hue-safe space`, () => {
      expect(variableValue(modeBlock(mode), "surface-attention")).toMatch(
        /^color-mix\(in oklab, var\(--attention\) [\d.]+%, transparent\)$/,
      );
    });
  }
});

describe("theme.css desktop portal hit testing", () => {
  it("carves portaled overlays out of native window drag regions", () => {
    const rule = css.match(/\[data-pult-portaled-overlay\]\s*\{([^}]*)\}/)?.[1];

    expect(rule).toBeDefined();
    expect(rule).toMatch(/(?:^|\s)app-region:\s*no-drag;/);
    expect(rule).toMatch(/-webkit-app-region:\s*no-drag;/);
  });
});

describe("theme.css resize width registration", () => {
  it("оставляет полосу иконок прозрачной при смене ширины колонок", () => {
    const rule = css.match(
      /::view-transition-group\(workspace-sidebar\)\s*\{([^}]*)\}/,
    )?.[1];

    expect(rule).toBeDefined();
    expect(rule).toMatch(
      /transparent\s+calc\(\s*var\(--pult-sidebar-rail-width\)[^,]+,\s*var\(--sidebar\) 0/,
    );
    expect(rule).not.toContain("background-color:");
  });

  it("registers --sidebar-width as a non-inherited length", () => {
    const rule = css.match(/@property --sidebar-width\s*\{([^}]*)\}/)?.[1];

    expect(rule).toBeDefined();
    expect(rule).toMatch(/syntax:\s*"<length>";/);
    expect(rule).toMatch(/inherits:\s*false;/);
    expect(rule).toMatch(/initial-value:\s*\d+px;/);
  });

  it("registers --secondary-swipe-width as non-inherited, keeping its var() fallback", () => {
    const rule = css.match(
      /@property --secondary-swipe-width\s*\{([^}]*)\}/,
    )?.[1];

    expect(rule).toBeDefined();
    expect(rule).toMatch(/syntax:\s*"\*";/);
    expect(rule).toMatch(/inherits:\s*false;/);
    expect(rule).not.toMatch(/initial-value/);
  });
});

describe("theme.css shimmer paint scope", () => {
  function ruleBody(selector: string, source = css): string {
    const at = source.indexOf(`${selector} {`);
    if (at === -1) throw new Error(`no ${selector} rule in theme.css`);
    return source.slice(at, source.indexOf("}", at));
  }

  const sweepPng = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "shine-sweep.png"),
  );

  function sweepChunks(png: Buffer): { type: string; data: Buffer }[] {
    const chunks: { type: string; data: Buffer }[] = [];
    let at = 8;
    while (at < png.length) {
      const length = png.readUInt32BE(at);
      chunks.push({
        type: png.toString("ascii", at + 4, at + 8),
        data: png.subarray(at + 8, at + 8 + length),
      });
      at += length + 12;
    }
    return chunks;
  }

  it("promotes shimmering elements to their own layer only while active", () => {
    expect(ruleBody("  .animate-shine-icon")).toMatch(
      /will-change:\s*transform;/,
    );
  });

  it("sweeps with the animated mask image instead of a CSS animation", () => {
    const shared = ruleBody("  .animate-shine-icon");

    expect(css).toMatch(/ {2}\.animate-shine,\n {2}\.animate-shine-icon \{/);
    expect(shared).toMatch(
      /-webkit-mask-image:\s*url\("\.\/shine-sweep\.png"\);/,
    );
    expect(shared).toMatch(
      /(?<!-)mask-image:\s*url\("\.\/shine-sweep\.png"\);/,
    );
    expect(shared).toMatch(/(?<!-)mask-size:\s*100% 100%;/);
    expect(shared).toMatch(/(?<!-)mask-repeat:\s*no-repeat;/);
    expect(shared).not.toMatch(/animation/);
    expect(ruleBody("  .animate-shine")).not.toMatch(/animation|background/);
    expect(css).not.toMatch(/@keyframes shine/);
  });

  it("ships a looping one-second sweep small enough for Vite to inline", () => {
    const chunks = sweepChunks(sweepPng);
    const control = chunks.find((chunk) => chunk.type === "acTL")?.data;
    const frames = chunks.filter((chunk) => chunk.type === "fcTL");
    const seconds = frames.reduce(
      (total, frame) =>
        total + frame.data.readUInt16BE(20) / frame.data.readUInt16BE(22),
      0,
    );

    expect(sweepPng.length).toBeLessThan(4096);
    expect(control?.readUInt32BE(0)).toBe(frames.length);
    expect(control?.readUInt32BE(4)).toBe(0);
    expect(frames.length).toBeGreaterThanOrEqual(20);
    expect(seconds).toBeCloseTo(1, 5);
  });

  it("drops the mask and releases the layer under inert or aria-hidden hosts", () => {
    const rule = css.match(
      /\[inert\] \.animate-shine,\s*\[inert\] \.animate-shine-icon,\s*\[aria-hidden="true"\] \.animate-shine,\s*\[aria-hidden="true"\] \.animate-shine-icon \{([^}]*)\}/,
    )?.[1];
    expect(rule).toBeDefined();
    expect(rule).toMatch(/(?<!-)mask-image:\s*none;/);
    expect(rule).toMatch(/-webkit-mask-image:\s*none;/);
    expect(rule).toMatch(/will-change:\s*auto;/);
  });

  it("drops the sweep under reduced motion", () => {
    const reduced = css.slice(
      css.lastIndexOf(
        "@media (prefers-reduced-motion: reduce)",
        css.indexOf("-webkit-text-fill-color: currentColor;"),
      ),
    );
    const rule = reduced.match(
      /\.animate-shine,\s*\.animate-shine-icon \{([^}]*)\}/,
    )?.[1];

    expect(rule).toBeDefined();
    expect(rule).toMatch(/(?<!-)mask-image:\s*none;/);
    expect(rule).toMatch(/-webkit-mask-image:\s*none;/);
  });
});
