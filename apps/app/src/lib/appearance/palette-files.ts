import { customThemeNameSchema, isBuiltInThemeId } from "@pult/domain";

const PALETTE_NAME_MAX_LENGTH = 64;

function sanitizePaletteName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\.css$/i, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^[._-]+/, "")
    .replace(/-+$/, "");
  return cleaned.length === 0 ? "palette" : cleaned;
}

export function uniquePaletteName(
  raw: string,
  taken: readonly string[],
): string {
  const base = sanitizePaletteName(raw);
  const takenSet = new Set(taken);
  const fits = (name: string) =>
    !takenSet.has(name) &&
    !isBuiltInThemeId(name) &&
    customThemeNameSchema.safeParse(name).success;
  const trimmedBase = base.slice(0, PALETTE_NAME_MAX_LENGTH);
  if (fits(trimmedBase)) return trimmedBase;
  for (let index = 2; ; index += 1) {
    const suffix = `-${index}`;
    const candidate = `${base.slice(0, PALETTE_NAME_MAX_LENGTH - suffix.length)}${suffix}`;
    if (fits(candidate)) return candidate;
  }
}

export function duplicatePaletteName(
  sourceId: string,
  sourceName: string,
  taken: readonly string[],
): string {
  const base = sourceId.startsWith("plugin:") ? sourceName : sourceId;
  return uniquePaletteName(`${base}-copy`, taken);
}

export function paletteFileName(name: string): string {
  return `${sanitizePaletteName(name)}.css`;
}

export function downloadPaletteFile(name: string, css: string): void {
  const url = URL.createObjectURL(new Blob([css], { type: "text/css" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = paletteFileName(name);
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
