import type { ITerminalOptions, Terminal } from "ghostty-web";
import { loadGhosttyRuntime } from "./terminal-modules";
import {
  isTerminalLinkActivation,
  type TerminalLinkTarget,
} from "./terminal-links";

interface GhosttySurfaceOptions {
  container: HTMLElement;
  signal: AbortSignal;
  fontFamily: string;
  theme: NonNullable<ITerminalOptions["theme"]>;
  onLink: (link: TerminalLinkTarget) => void;
  onInput: (data: string) => void;
  onKey?: (event: KeyboardEvent) => boolean;
}

export function writeGhosttyOutput(
  terminal: Pick<Terminal, "write">,
  data: string | Uint8Array,
  parsed?: () => void,
) {
  terminal.write(data);
  parsed?.();
}

export async function openGhosttySurface(options: GhosttySurfaceOptions) {
  const { container, signal } = options;
  const runtime = await loadGhosttyRuntime();
  if (signal.aborted) return null;
  const host = document.createElement("div");
  host.className = "relative h-full w-full overflow-hidden";
  const terminal = new runtime.Terminal({
    ghostty: runtime.ghostty,
    focusOnOpen: false,
    cursorBlink: true,
    fontFamily: options.fontFamily,
    fontSize: 12,
    theme: options.theme,
    scrollback: 10_000,
    linkActivation: (event, uri, source) => {
      if (isTerminalLinkActivation(event)) options.onLink({ source, uri });
    },
  });
  const fit = new runtime.FitAddon();
  function dispose() {
    signal.removeEventListener("abort", dispose);
    terminal.dispose();
    host.remove();
  }
  try {
    container.append(host);
    terminal.open(host);
    terminal.loadAddon(fit);
    fit.fit();
    fit.observeResize();
    terminal.onData(options.onInput);
    if (options.onKey) {
      const onKey = options.onKey;
      terminal.attachCustomKeyEventHandler((event) => !onKey(event));
    }
    signal.addEventListener("abort", dispose, { once: true });
    return {
      terminal,
      write(data: string | Uint8Array, parsed?: () => void) {
        writeGhosttyOutput(terminal, data, parsed);
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
