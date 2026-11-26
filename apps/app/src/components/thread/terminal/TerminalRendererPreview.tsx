import { useEffect, useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";
import {
  attachPreviewSession,
  type PreviewTerminal,
} from "./terminal-preview-session";
import { Button } from "@bb/shared-ui/button";
import { openGhosttySurface } from "./ghostty-terminal";
import {
  buildTerminalTheme,
  readTerminalFontFamily,
} from "./ThreadTerminalView";

type Renderer = "xterm" | "ghostty";
type Write = (data: Uint8Array | string, parsed?: () => void) => void;

function PreviewPane({
  renderer,
  label,
}: {
  renderer: Renderer;
  label: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const write = useRef<Write | null>(null);
  const [status, setStatus] = useState("Opening…");
  const [link, setLink] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [draftId, setDraftId] = useState("");
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const controller = new AbortController();
    const { signal } = controller;
    setStatus("Opening…");
    setLink("");
    const started = performance.now();
    const theme = buildTerminalTheme();
    const fontFamily = readTerminalFontFamily();
    let onInput = (data: string) =>
      write.current?.(data === "\r" ? "\r\n" : data);
    async function open(host: HTMLDivElement) {
      let view: PreviewTerminal | undefined;
      let fallback = "";
      if (renderer === "ghostty") {
        try {
          const surface = await openGhosttySurface({
            container: host,
            signal,
            theme,
            fontFamily,
            onLink: (target) => setLink(target.uri),
            onInput: (data) => onInput(data),
          });
          if (!surface || signal.aborted) return;
          const terminal = surface.terminal;
          view = {
            cols: terminal.cols,
            rows: terminal.rows,
            write: surface.write,
            onResize: terminal.onResize,
            reset() {
              terminal.clearSelection();
              terminal.write("\x1bc\x1b[3J");
            },
          };
        } catch (error) {
          if (signal.aborted) return;
          fallback = `Ghostty unavailable (${String(error)}). Using xterm.js. `;
        }
      }
      if (!view) {
        const [{ Terminal }, { FitAddon }] = await Promise.all([
          import("@xterm/xterm"),
          import("@xterm/addon-fit"),
        ]);
        if (signal.aborted) return;
        const terminal = new Terminal({
          fontFamily,
          fontSize: 12,
          theme,
          scrollback: 10_000,
          linkHandler: { activate: (_event, uri) => setLink(uri) },
        });
        const fit = new FitAddon();
        terminal.loadAddon(fit);
        signal.addEventListener("abort", () => terminal.dispose(), {
          once: true,
        });
        terminal.open(host);
        fit.fit();
        const observer = new ResizeObserver(() => fit.fit());
        observer.observe(host);
        signal.addEventListener("abort", () => observer.disconnect(), {
          once: true,
        });
        terminal.onData((data) => onInput(data));
        view = terminal;
      }
      write.current = view.write.bind(view);
      if (sessionId) {
        onInput = attachPreviewSession(view, sessionId, signal, (state) =>
          setStatus(fallback + state),
        );
        return;
      }
      write.current(
        new TextEncoder().encode(
          label + "\r\n\x1b[32mЦена\x1b[0m\r\n1%\r100%\r\n",
        ),
        () => {
          requestAnimationFrame(() => {
            if (!signal.aborted)
              setStatus(
                fallback +
                  `First frame · ${Math.round(performance.now() - started)} ms`,
              );
          });
        },
      );
    }
    void open(element).catch((error: unknown) => {
      if (signal.aborted) return;
      controller.abort();
      write.current = null;
      setStatus(String(error));
    });
    return () => {
      controller.abort();
      write.current = null;
    };
  }, [label, renderer, sessionId]);

  function writeBurst() {
    const data = new TextEncoder().encode(
      Array.from(
        { length: 2000 },
        (_, index) => `${label} ${index + 1} Цена\r\n`,
      ).join(""),
    );
    const start = performance.now();
    write.current?.(data, () =>
      setStatus(
        `2,000 lines parsed · ${Math.round(performance.now() - start)} ms`,
      ),
    );
  }

  return (
    <section className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-2 py-2">
        <strong>{label}</strong>
        <Button
          variant="outline"
          size="sm"
          disabled={!!sessionId}
          onClick={writeBurst}
        >
          Print 2,000 lines
        </Button>
        <output className="text-xs">{status}</output>
      </div>
      <div
        ref={container}
        aria-label={`Terminal ${label}`}
        className="relative h-64 w-full max-w-full resize-x overflow-hidden border border-border"
      />
      <form
        className="mt-2 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setSessionId(sessionId ? "" : draftId.trim());
        }}
      >
        <input
          aria-label={`Existing terminal ID for pane ${label}`}
          placeholder="Existing terminal ID"
          className="min-w-0 flex-1"
          value={draftId}
          disabled={!!sessionId}
          onChange={(event) => setDraftId(event.target.value)}
        />
        <Button
          size="sm"
          variant="outline"
          type="submit"
          disabled={!sessionId && !draftId.trim()}
        >
          {sessionId ? "Detach" : "Attach"}
        </Button>
      </form>
      {link && <output>{link}</output>}
    </section>
  );
}

export function TerminalRendererPreview() {
  const [renderer, setRenderer] = useState<Renderer>("ghostty");
  const [split, setSplit] = useState(true);
  return (
    <div className="grid gap-3 p-3">
      <div className="flex items-center gap-3">
        <label>
          Renderer{" "}
          <select
            value={renderer}
            onChange={(event) =>
              setRenderer(
                event.target.value === "ghostty" ? "ghostty" : "xterm",
              )
            }
          >
            <option value="ghostty">Ghostty</option>
            <option value="xterm">xterm.js</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={split}
            onChange={(event) => setSplit(event.target.checked)}
          />{" "}
          Second pane
        </label>
      </div>
      <div className="flex gap-3">
        <PreviewPane renderer={renderer} label="A" />
        {split && <PreviewPane renderer={renderer} label="B" />}
      </div>
    </div>
  );
}
