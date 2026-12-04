const GENERIC_FAMILY_PATTERN =
  /^(system-ui|sans-serif|serif|monospace|ui-monospace|ui-sans-serif|ui-serif|cursive|fantasy)$/i;
const BARE_FAMILY_PATTERN = /^[a-zA-Z][a-zA-Z0-9-]*$/;
const QUOTED_FAMILY_PATTERN = /^(['"])(.*)\1$/;
const FONT_PROBE_TEXT = "mmmmmmmmMMWli1O0@# fjord";
const PROBE_FONT_SIZE_PX = 16;
const PROBE_GENERICS = ["monospace", "serif", "sans-serif"] as const;

function quoteFontFamilyName(name: string): string {
  const bare = name.trim();
  if (bare.length === 0) return "";
  const quoted = bare.match(QUOTED_FAMILY_PATTERN);
  const unquoted = (quoted?.[2] ?? bare).replaceAll(/["'\\]/g, "").trim();
  if (unquoted.length === 0) return "";
  if (GENERIC_FAMILY_PATTERN.test(unquoted)) return unquoted.toLowerCase();
  if (BARE_FAMILY_PATTERN.test(unquoted)) return unquoted;
  return `"${unquoted}"`;
}

export function cssFontFamilies(input: string | null): string | null {
  if (input === null) return null;
  const families = input
    .split(",")
    .map(quoteFontFamilyName)
    .filter((name) => name.length > 0);
  return families.length > 0 ? families.join(", ") : null;
}

export function prependFontFamilies(
  custom: string | null,
  fallbackStack: string,
): string | null {
  const families = cssFontFamilies(custom);
  return families === null ? null : `${families}, ${fallbackStack}`;
}

type ProbeContext = Pick<CanvasRenderingContext2D, "font" | "measureText">;

let probeContext: ProbeContext | null | undefined;

function getProbeContext(): ProbeContext | null {
  if (probeContext !== undefined) return probeContext;
  if (typeof document === "undefined") return null;
  probeContext = document.createElement("canvas").getContext("2d");
  return probeContext;
}

export function setFontProbeContextForTest(
  context: ProbeContext | null | undefined,
): void {
  probeContext = context;
}

function probeWidth(context: ProbeContext, fontList: string): number {
  context.font = `${PROBE_FONT_SIZE_PX}px ${fontList}`;
  return context.measureText(FONT_PROBE_TEXT).width;
}

export function isFontFamilyAvailable(input: string): boolean {
  const families = cssFontFamilies(input);
  if (families === null) return true;
  if (
    families.split(", ").some((family) => GENERIC_FAMILY_PATTERN.test(family))
  )
    return true;
  const context = getProbeContext();
  if (context === null) return true;
  try {
    return PROBE_GENERICS.some(
      (generic) =>
        probeWidth(context, `${families}, ${generic}`) !==
        probeWidth(context, generic),
    );
  } catch {
    return true;
  }
}

export interface InstalledFontFamilies {
  families: readonly string[];
  status: "granted" | "denied" | "unsupported";
}

interface LocalFontData {
  family: string;
}

let installedFamilies: InstalledFontFamilies | null = null;

export async function queryInstalledFontFamilies(): Promise<InstalledFontFamilies> {
  if (installedFamilies !== null) return installedFamilies;
  const query: unknown = Reflect.get(window, "queryLocalFonts");
  if (typeof query !== "function") {
    installedFamilies = { families: [], status: "unsupported" };
    return installedFamilies;
  }
  try {
    const fonts: unknown = await query.call(window);
    const families = Array.isArray(fonts)
      ? [
          ...new Set(
            fonts
              .filter(
                (font): font is LocalFontData =>
                  typeof font === "object" &&
                  font !== null &&
                  typeof Reflect.get(font, "family") === "string",
              )
              .map((font) => font.family)
              .filter((family) => !family.startsWith(".")),
          ),
        ].sort((left, right) => left.localeCompare(right))
      : [];
    if (families.length === 0) return { families: [], status: "denied" };
    installedFamilies = { families, status: "granted" };
    return installedFamilies;
  } catch {
    return { families: [], status: "denied" };
  }
}
