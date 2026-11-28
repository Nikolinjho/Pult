import { TerminalWebSocketTransport } from "@pult/client-core";
import type { TerminalSession } from "@pult/server-contract";
import {
  forwardTerminalData,
  handleTerminalServerMessage,
} from "./ThreadTerminalView";
import { buildTerminalWebSocketUrl } from "./terminal-websocket-url";

export interface PreviewTerminal {
  cols: number;
  rows: number;
  write: (data: string | Uint8Array, parsed?: () => void) => void;
  reset: () => void;
  onResize: (handler: (size: { cols: number; rows: number }) => void) => {
    dispose(): void;
  };
}

export function attachPreviewSession(
  terminal: PreviewTerminal,
  terminalId: string,
  signal: AbortSignal,
  report: (status: string) => void,
) {
  let replayNextSeq: number | null = null;
  let status: TerminalSession["status"] = "starting";
  const replayWriteState = { suppressedWriteCount: 0 };
  const transport = new TerminalWebSocketTransport({
    url: buildTerminalWebSocketUrl({ terminalId }),
    shouldReconnect: () => !signal.aborted && status !== "exited",
    onConnectionState: (state) => {
      if (!signal.aborted) report(state);
    },
    onSequenceGap: () => terminal.reset(),
    onInputOverflow: () => report("Input queue full"),
    onInvalidMessage: () => report("Invalid terminal message"),
    onMessage(message) {
      handleTerminalServerMessage({
        terminal,
        message,
        replayNextSeq,
        replayWriteState,
        setReplayNextSeq: (value) => {
          replayNextSeq = value;
        },
        acknowledgeOutput: (seq) => transport.acknowledgeOutput(seq),
        onSessionChange: (session) => {
          status = session.status;
        },
      });
    },
  });
  const resize = terminal.onResize(({ cols, rows }) =>
    transport.sendResize(cols, rows),
  );
  const visibility = () =>
    transport.setVisible(document.visibilityState === "visible");
  document.addEventListener("visibilitychange", visibility, { signal });
  signal.addEventListener(
    "abort",
    () => {
      resize.dispose();
      transport.dispose();
    },
    { once: true },
  );
  transport.sendResize(terminal.cols, terminal.rows);
  visibility();
  transport.start();
  return (data: string) =>
    forwardTerminalData({
      data,
      sessionStatus: status,
      replayWriteState,
      onInput: (bytes) => transport.sendInput(bytes),
    });
}
