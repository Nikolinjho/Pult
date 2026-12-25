import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { encode } from "uqr";
import { usePrefersReducedMotion } from "@pult/shared-ui/hooks/use-media-query";
import { cn } from "@pult/shared-ui/lib/utils";
import { LIST_HOVER_TRANSITION } from "@pult/shared-ui/motion";
import { ToggleGroup, ToggleGroupItem } from "@pult/shared-ui/toggle-group";
import { useTranslate } from "../use-translate.js";
import { createQrTree, type QrTree as QrTreeScene } from "./renderer.js";
import { readSeason, saveSeason } from "./season-choice.js";
import { SEASONS, type Season } from "./seasons.js";

const DRAG_THRESHOLD_PX = 5;
const RADIANS_PER_PX = 0.012;

const SEASON_LABELS: Record<Season, string> = {
  spring: "Spring",
  summer: "Summer",
  autumn: "Autumn",
  winter: "Winter",
};

interface QrTreeProps {
  url: string;
  svg: string;
  label: string;
}

export function QrTree({ url, svg, label }: QrTreeProps) {
  const t = useTranslate();
  const still = usePrefersReducedMotion();
  const matrix = useMemo(() => encode(url, { border: 0 }).data, [url]);
  const [season, setSeason] = useState(() => readSeason(new Date()));
  const [codeShown, setCodeShown] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const stage = useRef<HTMLSpanElement>(null);
  const tree = useRef<QrTreeScene | null>(null);
  const drag = useRef<{ from: number; last: number } | null>(null);
  const dragged = useRef(false);
  const [initial] = useState({ matrix, season, still });

  useEffect(() => {
    const host = stage.current;
    if (!host) return;
    const canvas = document.createElement("canvas");
    canvas.className = "block size-full rounded-lg";
    canvas.setAttribute("aria-hidden", "true");
    host.append(canvas);
    const scene = createQrTree(canvas, {
      ...initial,
      onUnavailable: () => setUnavailable(true),
    });
    if (!scene) {
      canvas.remove();
      return;
    }
    tree.current = scene;
    return () => {
      tree.current = null;
      scene.destroy();
      canvas.remove();
    };
  }, [initial]);
  useEffect(() => tree.current?.setMatrix(matrix), [matrix]);
  useEffect(() => tree.current?.setSeason(season), [season]);
  useEffect(() => tree.current?.setStill(still), [still]);
  useEffect(() => tree.current?.setFlat(codeShown), [codeShown]);

  if (unavailable) {
    return (
      <img
        width={192}
        height={192}
        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
        alt={label}
      />
    );
  }

  const turn = (event: ReactPointerEvent) => {
    if (!drag.current) return;
    if (Math.abs(event.clientX - drag.current.from) > DRAG_THRESHOLD_PX)
      dragged.current = true;
    if (dragged.current)
      tree.current?.turn((event.clientX - drag.current.last) * RADIANS_PER_PX);
    drag.current.last = event.clientX;
  };
  const release = () => {
    drag.current = null;
  };

  return (
    <div className="max-w-88 space-y-2">
      <button
        type="button"
        aria-label={
          codeShown ? `${label}. ${t("Show the tree")}` : t("Show the QR code")
        }
        className="block aspect-square w-full cursor-pointer touch-pan-y rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onPointerDown={(event) => {
          dragged.current = false;
          if (event.button !== 0) return;
          drag.current = { from: event.clientX, last: event.clientX };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={turn}
        onPointerUp={release}
        onPointerCancel={release}
        onClick={(event) => {
          if (dragged.current && event.detail > 0) return;
          setCodeShown((shown) => !shown);
        }}
      >
        <span ref={stage} className="block size-full" />
      </button>
      <p className="text-center text-xs text-muted-foreground">
        {t(
          codeShown
            ? "Click the code to bring back the tree."
            : "Click the tree to show the QR code. Drag to turn it.",
        )}
      </p>
      <ToggleGroup
        type="single"
        aria-label={t("Tree season")}
        value={season}
        onValueChange={(next) => {
          const chosen = SEASONS.find((value) => value === next);
          if (!chosen) return;
          setSeason(chosen);
          saveSeason(chosen, new Date());
        }}
        className="grid w-full grid-cols-4 gap-0.5 rounded-md bg-muted/50 p-0.5"
      >
        {SEASONS.map((value) => (
          <ToggleGroupItem
            key={value}
            value={value}
            className={cn(
              "h-6 min-w-0 whitespace-nowrap rounded-sm px-2 text-xs font-normal text-muted-foreground shadow-none hover:bg-state-hover hover:text-foreground data-[state=on]:bg-state-active data-[state=on]:text-foreground data-[state=on]:hover:bg-state-active",
              "max-md:pointer-coarse:h-9 max-md:pointer-coarse:text-sm",
              LIST_HOVER_TRANSITION,
            )}
          >
            {t(SEASON_LABELS[value])}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
