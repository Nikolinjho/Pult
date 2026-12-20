import { useLayoutEffect, useRef, useState } from "react";
import type { ExperimentalDiffLineCommentAnchor } from "@pult/plugin-sdk";
import type { ParsedGitDiffFile } from "@pult/shared-ui/git-diff/parsing";
import { observeSharedResize } from "@pult/shared-ui/lib/shared-resize-observer";
import { getDiffShadowRoots } from "@pult/shared-ui/git-diff/patch-text";
import { DiffQuoteRange, type DiffQuoteRow } from "./DiffQuoteRange";

interface QuoteLayout {
  left: number;
  width: number;
  rows: DiffQuoteRow[];
}

function readQuoteLayout(
  layer: HTMLElement,
  root: ShadowRoot,
  file: ParsedGitDiffFile,
  side: ExperimentalDiffLineCommentAnchor["side"],
  endLine: number,
): QuoteLayout | null {
  const old = side === "old";
  const column = root.querySelector<HTMLElement>(
    old
      ? "[data-deletions], [data-unified]"
      : "[data-additions], [data-unified]",
  );
  if (!column) return null;
  const unifiedOld = old && column.hasAttribute("data-unified");
  const source = old ? file.deletionLines : file.additionLines;
  let firstLine = 1;
  let sourceIndex = 0;
  if (file.isPartial) {
    const hunk = file.hunks.find((item) => {
      const start = old ? item.deletionStart : item.additionStart;
      return (
        start <= endLine &&
        endLine < start + (old ? item.deletionCount : item.additionCount)
      );
    });
    if (!hunk) return null;
    firstLine = old ? hunk.deletionStart : hunk.additionStart;
    sourceIndex = old ? hunk.deletionLineIndex : hunk.additionLineIndex;
  }

  const bounds = layer.getBoundingClientRect();
  const rect = column.getBoundingClientRect();
  const rows: DiffQuoteRow[] = [];
  for (const row of column.querySelectorAll<HTMLElement>("[data-line]")) {
    const type = row.dataset.lineType;
    if (type === (old ? "change-addition" : "change-deletion")) continue;
    const context = type !== "change-addition" && type !== "change-deletion";
    const number = Number(
      unifiedOld && context ? row.dataset.altLine : row.dataset.line,
    );
    if (!Number.isSafeInteger(number) || number < firstLine) continue;
    if (number > endLine) break;
    const text = source[sourceIndex + number - firstLine];
    if (text === undefined) continue;
    const position = row.getBoundingClientRect();
    if (position.height <= 0) continue;
    if (rows.at(-1)?.number !== number - 1) rows.length = 0;
    rows.push({
      number,
      top: position.top - bounds.top,
      height: position.height,
      line: {
        prefix: context ? " " : old ? "-" : "+",
        text: text.replace(/(?:\r\n|\n|\r)$/u, ""),
      },
    });
  }
  if (rows.at(-1)?.number !== endLine) return null;
  return { left: rect.left - bounds.left, width: rect.width, rows };
}

export function PierreDiffQuote({
  file,
  anchor,
}: {
  file: ParsedGitDiffFile;
  anchor: ExperimentalDiffLineCommentAnchor;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<QuoteLayout | null>(null);
  const { side, line, experimental_quote: quote } = anchor;

  useLayoutEffect(() => {
    const element = layer.current;
    if (!element) return;
    const [root] = getDiffShadowRoots(element.parentElement);
    if (!root) return;
    const measure = () => readQuoteLayout(element, root, file, side, line);
    setLayout(measure());
    const mutations = new MutationObserver((records) => {
      if (
        records.some(
          ({ target }) =>
            !(target instanceof Element) || !target.closest("[data-gutter]"),
        )
      ) {
        setLayout(measure());
      }
    });
    mutations.observe(root, { childList: true, subtree: true });
    const stopResize = observeSharedResize(element, {
      read: measure,
      write: setLayout,
    });
    return () => {
      mutations.disconnect();
      stopResize();
    };
  }, [file, side, line]);

  return (
    <div
      className="pointer-events-none absolute inset-0 z-10 focus-within:z-20"
      ref={layer}
    >
      {layout && quote && (
        <div
          className="absolute inset-y-0"
          style={{ left: layout.left, width: layout.width }}
        >
          <DiffQuoteRange
            key={`${side}:${layout.rows[0]?.number}:${line}`}
            {...quote}
            rows={layout.rows}
            side={side}
          />
        </div>
      )}
    </div>
  );
}
