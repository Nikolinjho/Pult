import type { ITheme, Terminal } from "ghostty-web";
import { matchesAppShortcutKey } from "@pult/domain";
import { createGhosttySearch } from "./ghostty-search";
import { createTerminalFileLinkProvider } from "./terminal-file-links";
import type {
  OpenTerminalOptions,
  TerminalEmulator,
} from "./terminal-emulator";
import { loadGhosttyRuntime } from "./terminal-modules";
import { isTerminalLinkActivation } from "./terminal-links";

const ANSI_NEW_LINE_MODE = "\x1b[20h";

function resolveGhosttyTheme(theme: ITheme): ITheme {
  let context: CanvasRenderingContext2D | null = null;
  const colors: Record<string, string> = {};
  for (const [name, color] of Object.entries(theme)) {
    if (!color) continue;
    if (/^#[\da-f]{6}$/iu.test(color)) {
      colors[name] = color;
      continue;
    }
    context ??= document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true });
    if (!context) continue;
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const rgb = context.getImageData(0, 0, 1, 1).data.subarray(0, 3);
    colors[name] =
      "#" +
      Array.from(rgb, (channel) => channel.toString(16).padStart(2, "0")).join(
        "",
      );
  }
  return colors;
}

function createOscReader({
  onTitle,
  onCwd,
}: Pick<OpenTerminalOptions, "onTitle" | "onCwd">) {
  let mode:
    | "text"
    | "escape"
    | "osc"
    | "osc-escape"
    | "ignored-string"
    | "ignored-escape" = "text";
  let payload: string | null = null;
  const decoder = new TextDecoder();

  function finish() {
    if (payload?.startsWith("7;")) onCwd(payload.slice(2));
    else if (payload?.startsWith("0;") || payload?.startsWith("2;"))
      onTitle(payload.slice(2));
    mode = "text";
    payload = null;
  }

  return {
    reset() {
      mode = "text";
      payload = null;
      decoder.decode();
    },
    read(data: string | Uint8Array) {
      if (
        mode === "text" &&
        !(typeof data === "string"
          ? data.includes("\x1b")
          : data.includes(0x1b))
      )
        return;
      const text =
        typeof data === "string"
          ? data
          : decoder.decode(data, { stream: true });
      for (const char of text) {
        if (char === "\x18" || char === "\x1a") {
          mode = "text";
          payload = null;
        } else if (mode === "ignored-string" || mode === "ignored-escape") {
          if (mode === "ignored-escape" && char === "\\") mode = "text";
          else mode = char === "\x1b" ? "ignored-escape" : "ignored-string";
        } else if (char === "\x1b") {
          mode = mode === "osc" ? "osc-escape" : "escape";
        } else if (mode === "osc-escape" && char === "\\") {
          finish();
        } else if (mode === "escape" || mode === "osc-escape") {
          if (char === "]") {
            mode = "osc";
            payload = "";
          } else {
            mode = "PX^_".includes(char) ? "ignored-string" : "text";
            payload = null;
          }
        } else if (mode === "osc") {
          if (char === "\x07") finish();
          else if (payload !== null)
            payload = payload.length < 8192 ? payload + char : null;
        }
      }
    },
  };
}

function pasteGhosttyText(terminal: Terminal, text: string) {
  const normalized = text.replace(/\r?\n/gu, "\r");
  terminal.paste(
    terminal.hasBracketedPaste()
      ? normalized.replaceAll("\x1b", "␛")
      : normalized,
  );
}

function attachGhosttyInput(
  terminal: Terminal,
  host: HTMLElement,
  signal: AbortSignal,
) {
  let waitingForIme = false;
  const capture = { capture: true, signal };
  host.addEventListener(
    "keydown",
    (event) => {
      waitingForIme = event.keyCode === 229 && !event.isComposing;
    },
    capture,
  );
  host.addEventListener(
    "compositionstart",
    () => {
      waitingForIme = false;
    },
    capture,
  );
  host.addEventListener(
    "beforeinput",
    (event) => {
      if (
        waitingForIme &&
        !event.isComposing &&
        event.inputType === "insertText" &&
        event.data
      ) {
        waitingForIme = false;
        event.preventDefault();
        terminal.input(event.data, true);
      }
    },
    capture,
  );
  host.addEventListener(
    "paste",
    (event) => {
      const text = event.clipboardData?.getData("text/plain");
      if (!text) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      pasteGhosttyText(terminal, text);
    },
    capture,
  );
}

export async function openGhosttyEmulator(
  options: OpenTerminalOptions,
): Promise<TerminalEmulator | null> {
  const runtime = await loadGhosttyRuntime();
  if (options.signal.aborted) return null;
  const host = document.createElement("div");
  host.className = "relative h-full w-full overflow-hidden";
  const terminal = new runtime.Terminal({
    ghostty: runtime.ghostty,
    focusOnOpen: false,
    copyOnSelect: false,
    cursorBlink: true,
    fontFamily: options.fontFamily,
    fontSize: options.fontSize,
    theme: resolveGhosttyTheme(options.theme),
    scrollback: 10_000,
    linkHover: (uri, source) =>
      options.onHover(uri === null ? null : { source, uri }),
    linkActivation: (event, uri, source) => {
      if (isTerminalLinkActivation(event)) options.onLink({ source, uri });
    },
  });
  const fit = new runtime.FitAddon();
  const dispose = () => {
    terminal.dispose();
    host.remove();
  };
  try {
    options.container.appendChild(host);
    terminal.open(host);
    terminal.write(ANSI_NEW_LINE_MODE);
    terminal.loadAddon(fit);
    const fileLinks = createTerminalFileLinkProvider({ terminal, ...options });
    terminal.registerLinkProvider({
      provideLinks(row, callback) {
        fileLinks.provideLinks(row + 1, (links) =>
          callback(
            links?.map((link) => ({
              text: link.text,
              range: {
                start: { x: link.range.start.x - 1, y: link.range.start.y - 1 },
                end: { x: link.range.end.x - 1, y: link.range.end.y - 1 },
              },
              activate(event) {
                link.activate(event, link.text);
              },
            })),
          ),
        );
      },
    });
    const search = createGhosttySearch(terminal);
    terminal.onResize(() => search.refresh());
    options.signal.addEventListener(
      "abort",
      () => {
        search.dispose();
        dispose();
      },
      { once: true },
    );
    attachGhosttyInput(terminal, host, options.signal);
    const metadata = createOscReader(options);
    return {
      get cols() {
        return terminal.cols;
      },
      get rows() {
        return terminal.rows;
      },
      get textarea() {
        return terminal.textarea;
      },
      get applicationCursorKeysMode() {
        return terminal.getMode(1);
      },
      search,
      fit: () => fit.fit(),
      remeasureFont() {
        const family = terminal.options.fontFamily;
        terminal.options.fontFamily = family + " ";
        terminal.options.fontFamily = family;
      },
      setAppearance(theme, font, scheduleFit) {
        if (
          terminal.options.fontFamily !== font.family ||
          terminal.options.fontSize !== font.size
        ) {
          terminal.options.fontFamily = font.family;
          terminal.options.fontSize = font.size;
          scheduleFit();
        }
        terminal.options.theme = resolveGhosttyTheme(theme);
      },
      attachCustomKeyEventHandler(handler) {
        terminal.attachCustomKeyEventHandler((event) => {
          const allow = handler(event);
          if (
            !event.defaultPrevented &&
            !event.shiftKey &&
            matchesAppShortcutKey(event, "v") &&
            (event.ctrlKey || event.metaKey)
          )
            return false;
          return !allow;
        });
      },
      focus: () => terminal.textarea?.focus({ preventScroll: true }),
      blur: () => terminal.textarea?.blur(),
      getSelection: () => terminal.getSelection(),
      clearSelection: () => terminal.clearSelection(),
      onSelectionChange: terminal.onSelectionChange,
      onData: terminal.onData,
      onResize: terminal.onResize,
      paste: (data) => pasteGhosttyText(terminal, data),
      input: (data) => terminal.input(data, true),
      reset() {
        metadata.reset();
        terminal.clearSelection();
        terminal.write("\x1bc\x1b[3J" + ANSI_NEW_LINE_MODE);
        search.refresh();
      },
      write(data, parsed) {
        terminal.write(data);
        metadata.read(data);
        search.refresh();
        parsed?.();
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
