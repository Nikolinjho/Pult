import type { TerminalRenderer } from "@pult/domain";
import { isGhosttyTerminalAvailable } from "@/lib/pult-desktop";

export function terminalRendererForClient(
  preference: TerminalRenderer | null,
): TerminalRenderer | null {
  return isGhosttyTerminalAvailable() ? preference : "xterm";
}

export function importTerminalModules() {
  return Promise.all([
    import("@xterm/xterm"),
    import("@xterm/addon-fit"),
    import("@xterm/addon-web-links"),
    import("@xterm/addon-unicode11"),
    import("@xterm/addon-search"),
  ]);
}

export function importTerminalWebglAddon() {
  return import("@xterm/addon-webgl");
}

export function preloadTerminalModules(
  renderer: TerminalRenderer | null,
): void {
  if (renderer === null) return;
  if (renderer === "ghostty") {
    void loadGhosttyRuntime().catch(() => undefined);
    return;
  }
  void importTerminalModules().catch(() => undefined);
  void importTerminalWebglAddon().catch(() => undefined);
}

async function importGhosttyRuntime() {
  const { Ghostty, Terminal, FitAddon } = await import("ghostty-web");
  return { ghostty: await Ghostty.load(), Terminal, FitAddon };
}

let ghosttyRuntime: ReturnType<typeof importGhosttyRuntime> | undefined;

export function loadGhosttyRuntime() {
  ghosttyRuntime ??= importGhosttyRuntime().catch((error: unknown) => {
    ghosttyRuntime = undefined;
    throw error;
  });
  return ghosttyRuntime;
}
