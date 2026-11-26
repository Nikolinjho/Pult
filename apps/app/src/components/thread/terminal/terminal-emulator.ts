import type { TerminalRenderer } from "@bb/domain";
import type {
  IDisposable,
  ITerminalAddon,
  ITheme,
  Terminal as XTermTerminal,
} from "@xterm/xterm";
import type { ExperimentalFileOpenOptions } from "@get-bb/plugin-sdk";
import type { TerminalSearch } from "./TerminalFindBar";
import { createXtermSearch } from "./xterm-search";
import { createTerminalFileLinkProvider } from "./terminal-file-links";
import {
  importTerminalModules,
  importTerminalWebglAddon,
} from "./terminal-modules";
import {
  createTerminalOsc8LinkHandler,
  isTerminalLinkActivation,
  type TerminalLinkTarget,
} from "./terminal-links";
import { forwardLateImeInput } from "./terminal-late-ime-input";

export const TERMINAL_ALLOW_PROPOSED_API = true;

export interface TerminalEmulator extends Pick<
  XTermTerminal,
  | "write"
  | "reset"
  | "getSelection"
  | "clearSelection"
  | "onSelectionChange"
  | "onData"
  | "onResize"
  | "focus"
  | "blur"
  | "paste"
  | "input"
  | "textarea"
  | "cols"
  | "rows"
  | "attachCustomKeyEventHandler"
> {
  readonly search: TerminalSearch;
  readonly applicationCursorKeysMode: boolean;
  fit(): void;
  remeasureFont(): void;
  setAppearance(
    theme: ITheme,
    fontFamily: string,
    scheduleFit: () => void,
  ): void;
}

export interface OpenTerminalOptions {
  container: HTMLElement;
  signal: AbortSignal;
  fontFamily: string;
  theme: ITheme;
  hostId: string;
  getCwd(): string;
  onCwd(data: string): void;
  onTitle(title: string): void;
  onLink(target: TerminalLinkTarget): void;
  onHover(target: TerminalLinkTarget | null): void;
  openFile(intent: ExperimentalFileOpenOptions): void;
  onGhosttyError(reason: string): void;
}

interface WebglRendererAddon extends ITerminalAddon {
  onContextLoss: (listener: () => void) => IDisposable;
}

type TerminalAddonLoader = Pick<XTermTerminal, "loadAddon">;
interface TerminalWebglAddonModule {
  WebglAddon: new () => WebglRendererAddon;
}
type TerminalWebglAddonImporter = () => Promise<TerminalWebglAddonModule>;

export async function loadOptionalTerminalWebglAddon(
  importAddon: TerminalWebglAddonImporter,
): Promise<TerminalWebglAddonModule | null> {
  try {
    return await importAddon();
  } catch {
    return null;
  }
}

export function loadTerminalWebglRenderer(
  terminal: TerminalAddonLoader,
  createAddon: () => WebglRendererAddon,
): boolean {
  let addon: WebglRendererAddon | null = null;
  let contextLossDisposable: IDisposable | null = null;
  try {
    addon = createAddon();
    contextLossDisposable = addon.onContextLoss(() => {
      contextLossDisposable?.dispose();
      addon?.dispose();
    });
    terminal.loadAddon(addon);
    return true;
  } catch {
    contextLossDisposable?.dispose();
    addon?.dispose();
    return false;
  }
}

export function applyTerminalFontFamily(
  terminal: Pick<XTermTerminal, "options">,
  fontFamily: string,
  scheduleFit: () => void,
): boolean {
  if (terminal.options.fontFamily === fontFamily) {
    return false;
  }
  terminal.options.fontFamily = fontFamily;
  scheduleFit();
  return true;
}

export function forceTerminalFontMeasurement(
  terminal: Pick<
    XTermTerminal,
    "options" | "clearTextureAtlas" | "refresh" | "rows"
  >,
): void {
  const fontFamily = terminal.options.fontFamily;
  terminal.options.fontFamily = `${fontFamily} `;
  terminal.options.fontFamily = fontFamily;
  terminal.clearTextureAtlas();
  terminal.refresh(0, terminal.rows - 1);
}

async function openXterm(
  options: OpenTerminalOptions,
): Promise<TerminalEmulator | null> {
  const [
    [
      { Terminal },
      { FitAddon },
      { WebLinksAddon },
      { Unicode11Addon },
      { SearchAddon },
    ],
    webgl,
  ] = await Promise.all([
    importTerminalModules(),
    loadOptionalTerminalWebglAddon(importTerminalWebglAddon),
  ]);
  if (options.signal.aborted) return null;
  const terminal = new Terminal({
    allowProposedApi: TERMINAL_ALLOW_PROPOSED_API,
    convertEol: true,
    cursorBlink: true,
    fontFamily: options.fontFamily,
    fontSize: 12,
    linkHandler: createTerminalOsc8LinkHandler({
      onActivate: options.onLink,
      onHover: options.onHover,
    }),
    scrollback: 10_000,
    theme: options.theme,
  });
  const fit = new FitAddon();
  const searchAddon = new SearchAddon();
  try {
    terminal.loadAddon(searchAddon);
    terminal.parser.registerOscHandler(7, (data) => {
      options.onCwd(data);
      return false;
    });
    terminal.onTitleChange(options.onTitle);
    terminal.registerLinkProvider(
      createTerminalFileLinkProvider({ terminal, ...options }),
    );
    terminal.loadAddon(fit);
    terminal.loadAddon(new Unicode11Addon());
    terminal.unicode.activeVersion = "11";
    terminal.loadAddon(
      new WebLinksAddon(
        (event, uri) => {
          if (isTerminalLinkActivation(event))
            options.onLink({ source: "detected-url", uri });
        },
        {
          hover: (_event, uri) =>
            options.onHover({ source: "detected-url", uri }),
          leave: () => options.onHover(null),
        },
      ),
    );
    if (webgl)
      loadTerminalWebglRenderer(terminal, () => new webgl.WebglAddon());
    terminal.open(options.container);
    const ime = forwardLateImeInput(terminal);
    options.signal.addEventListener(
      "abort",
      () => {
        ime.dispose();
        terminal.dispose();
      },
      { once: true },
    );
  } catch (error) {
    terminal.dispose();
    throw error;
  }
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
      return terminal.modes.applicationCursorKeysMode;
    },
    search: createXtermSearch(searchAddon),
    fit: () => fit.fit(),
    remeasureFont: () => forceTerminalFontMeasurement(terminal),
    setAppearance(theme, fontFamily, scheduleFit) {
      applyTerminalFontFamily(terminal, fontFamily, scheduleFit);
      terminal.options.theme = theme;
    },
    attachCustomKeyEventHandler: (handler) =>
      terminal.attachCustomKeyEventHandler(handler),
    focus: () => terminal.focus(),
    blur: () => terminal.blur(),
    getSelection: () => terminal.getSelection(),
    clearSelection: () => terminal.clearSelection(),
    onSelectionChange: terminal.onSelectionChange,
    onData: terminal.onData,
    onResize: terminal.onResize,
    paste: (data) => terminal.paste(data),
    input: (data) => terminal.input(data),
    reset: () => terminal.reset(),
    write: (data, parsed) => terminal.write(data, parsed),
  };
}

export async function openTerminalEmulator(
  renderer: TerminalRenderer,
  options: OpenTerminalOptions,
): Promise<TerminalEmulator | null> {
  if (renderer === "ghostty") {
    try {
      const { openGhosttyEmulator } = await import("./ghostty-terminal");
      if (options.signal.aborted) return null;
      return await openGhosttyEmulator(options);
    } catch (error) {
      if (options.signal.aborted) return null;
      options.onGhosttyError(
        error instanceof Error ? error.message : String(error),
      );
    }
  }
  return openXterm(options);
}
