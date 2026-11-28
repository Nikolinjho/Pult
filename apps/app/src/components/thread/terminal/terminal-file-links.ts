import type { ILinkProvider, IBufferRange } from "@xterm/xterm";
import {
  isAbsoluteHostPath,
  joinHostPath,
  normalizeHostPath,
} from "@pult/domain";
import type { ExperimentalFileOpenOptions } from "@pult/plugin-sdk";
import {
  logicalBufferLines,
  type TerminalTextBuffer,
} from "./terminal-buffer-text";
import { isTerminalLinkActivation } from "./terminal-links";

export function createTerminalFileLinkProvider({
  terminal,
  getCwd,
  hostId,
  openFile,
}: {
  terminal: { buffer: { active: TerminalTextBuffer } };
  getCwd: () => string;
  hostId: string;
  openFile: (intent: ExperimentalFileOpenOptions) => void;
}): ILinkProvider {
  return {
    provideLinks(lineNumber, callback) {
      const buffer = terminal.buffer.active;
      let start = lineNumber - 1;
      while (start > 0 && buffer.getLine(start)?.isWrapped) start--;
      const logical = logicalBufferLines(buffer, start).next().value;
      if (!logical) return callback([]);
      const { text, cells } = logical;
      const links = [];
      const pattern =
        /"[^"\r\n]+"(?::\d+){0,2}|'[^'\r\n]+'(?::\d+){0,2}|[^\s"'`<>()[\]{}]+/gu;
      for (const match of text.matchAll(pattern)) {
        const raw = match[0].replace(/[.,;:!?]+$/u, "");
        if (raw.length > 32_768 || /^[a-z][a-z\d+.-]*:\/\//iu.test(raw))
          continue;
        const parsed = /^(.*?)(?::(\d+))?(?::(\d+))?$/u.exec(raw);
        if (!parsed) continue;
        const path = parsed[1]!.replace(/^("|')|("|')$/gu, "");
        if (
          !/[\\/]/u.test(path) &&
          !/^[\w.-]+\.[\w-]+$/u.test(path) &&
          !parsed[2]
        )
          continue;
        if (
          path.startsWith("~") ||
          (/^[a-z][a-z\d+.-]*:/iu.test(path) && !/^[a-z]:[\\/]/iu.test(path))
        )
          continue;
        const resolved = isAbsoluteHostPath(path)
          ? normalizeHostPath(path)
          : joinHostPath({ rootPath: getCwd(), relativePath: path });
        if (!resolved) continue;
        const line = parsed[2] === undefined ? null : Number(parsed[2]);
        const column = parsed[3] === undefined ? null : Number(parsed[3]);
        if (
          (line !== null && (!Number.isSafeInteger(line) || line < 1)) ||
          (column !== null && (!Number.isSafeInteger(column) || column < 1))
        )
          continue;
        const first = cells[match.index];
        const last = cells[match.index + raw.length - 1];
        if (
          !first ||
          !last ||
          lineNumber - 1 < first.row ||
          lineNumber - 1 > last.row
        )
          continue;
        const range: IBufferRange = {
          start: { x: first.column + 1, y: first.row + 1 },
          end: { x: last.column + last.width, y: last.row + 1 },
        };
        links.push({
          text: raw,
          range,
          activate: (event: MouseEvent) => {
            if (!isTerminalLinkActivation(event)) return;
            openFile({
              target: { kind: "host", hostId, path: resolved },
              location: line === null ? null : { kind: "line", line, column },
            });
          },
        });
      }
      callback(links);
    },
  };
}

export function parseTerminalReportedCwd(data: string): string | null {
  try {
    const url = new URL(data);
    if (url.protocol !== "file:") return null;
    return decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:\/)/u, "$1");
  } catch {
    return null;
  }
}
