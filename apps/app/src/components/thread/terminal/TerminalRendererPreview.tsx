import { readTerminalFontSize } from "@/lib/appearance/appearance-preferences";
import { useEffect, useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";
import { attachPreviewSession } from "./terminal-preview-session";
import { observeSharedResize } from "@pult/shared-ui/lib/shared-resize-observer";
import { Button } from "@pult/shared-ui/button";
import type { TerminalRenderer as Renderer } from "@pult/domain";
import {
  openTerminalEmulator,
  type TerminalEmulator,
} from "./terminal-emulator";
import { parseTerminalReportedCwd } from "./terminal-file-links";
import {
  buildTerminalTheme,
  readTerminalFontFamily,
} from "./ThreadTerminalView";

function printLinkExamples(view: TerminalEmulator) {
  const padding = " ".repeat(Math.max(0, view.cols - 4));
  view.write(
    "\x1b]8;;https://one.example/\x07Open\x1b]8;;\x07" +
      "\x1b]8;;https://two.example/\x07Open\x1b]8;;\x07\r\n" +
      padding +
      "src/price.ts:12\r\n",
  );
}

function PreviewPane({
  renderer,
  label,
}: {
  renderer: Renderer;
  label: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const emulator = useRef<TerminalEmulator | null>(null);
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
    async function open(host: HTMLDivElement) {
      const metadata = { fallback: "", cwd: "/demo" };
      const view = await openTerminalEmulator(renderer, {
        container: host,
        signal,
        fontFamily,
        fontSize: readTerminalFontSize(),
        theme,
        hostId: "preview",
        getCwd: () => metadata.cwd,
        onCwd: (data) => {
          metadata.cwd = parseTerminalReportedCwd(data) ?? metadata.cwd;
        },
        onTitle: () => {},
        onLink: ({ uri }) => setLink(uri),
        onHover: () => {},
        openFile: ({ target, location }) =>
          setLink(
            target.path +
              (location?.kind === "line" ? ":" + location.line : ""),
          ),
        onGhosttyError: (reason) => {
          metadata.fallback = `Ghostty unavailable (${reason}). Using xterm.js. `;
        },
      });
      if (!view || signal.aborted) return;
      emulator.current = view;
      const resize = () => {
        if (host.clientWidth > 0 && host.clientHeight > 0) view.fit();
      };
      resize();
      const stopResize = observeSharedResize(host, {
        read: (entry) =>
          entry !== undefined &&
          entry.contentRect.width > 0 &&
          entry.contentRect.height > 0,
        write: (visible) => {
          if (visible) view.fit();
        },
      });
      signal.addEventListener("abort", stopResize, {
        once: true,
      });
      if (sessionId) {
        view.onData(
          attachPreviewSession(view, sessionId, signal, (state) =>
            setStatus(metadata.fallback + state),
          ),
        );
        return;
      }
      view.onData((data) => view.write(data === "\r" ? "\r\n" : data));
      view.write(
        new TextEncoder().encode(
          label + "\r\n\x1b[32mЦена\x1b[0m\r\n1%\r100%\r\n",
        ),
        () => {
          requestAnimationFrame(() => {
            if (!signal.aborted)
              setStatus(
                metadata.fallback +
                  `First frame · ${Math.round(performance.now() - started)} ms`,
              );
          });
        },
      );
      printLinkExamples(view);
    }
    void open(element).catch((error: unknown) => {
      if (signal.aborted) return;
      controller.abort();
      emulator.current = null;
      setStatus(String(error));
    });
    return () => {
      controller.abort();
      emulator.current = null;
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
    emulator.current?.write(data, () =>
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
        <Button
          variant="outline"
          size="sm"
          disabled={!!sessionId}
          onClick={() => {
            if (emulator.current) printLinkExamples(emulator.current);
          }}
        >
          Print links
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
