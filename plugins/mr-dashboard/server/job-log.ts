const FAILED_LINE_PATTERN =
  /\b(error|errors|fail|failed|failure|fatal|exception|panic)\b|✕|✖|×|●/i;

const RUNNER_PREFIX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2}) [0-9A-Za-z]{3}(?:\+| )?/;

const ANSI_ESCAPE =
  /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g;

const SECTION_MARKER =
  /section_(?:start|end):\d+:[^\s\r\u001b[]*(?:\[[^\]]*\])?/g;

function lastVisibleSegment(line: string): string {
  const segments = line.split("\r");
  for (let index = segments.length - 1; index >= 0; index--) {
    const segment = segments[index]!;
    if (segment.trim().length > 0) return segment;
  }
  return "";
}

export function cleanJobLog(text: string): string {
  const cleaned: string[] = [];
  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = lastVisibleSegment(
      raw
        .split("\r")
        .map((segment) =>
          segment
            .replace(RUNNER_PREFIX, "")
            .replace(ANSI_ESCAPE, "")
            .replace(SECTION_MARKER, ""),
        )
        .join("\r"),
    ).replace(/\s+$/, "");
    if (line.length === 0) {
      if (/section_(?:start|end):/.test(raw)) continue;
      if (cleaned.length === 0 || cleaned.at(-1) === "") continue;
    }
    cleaned.push(line);
  }
  while (cleaned.at(-1) === "") cleaned.pop();
  return cleaned.join("\n");
}

export function failedLineIndices(lines: readonly string[]): number[] {
  const indices: number[] = [];
  lines.forEach((line, index) => {
    if (FAILED_LINE_PATTERN.test(line)) indices.push(index);
  });
  return indices;
}
