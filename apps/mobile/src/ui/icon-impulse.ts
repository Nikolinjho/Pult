import type { IconName } from "./icon-map";

export function iconImpulse(name: IconName) {
  switch (name) {
    case "Settings":
    case "Plus":
      return { turn: 45, shift: 0, scale: 0.08 };
    case "RotateCcw":
      return { turn: -75, shift: 0, scale: 0 };
    case "ArrowReloadHorizontal":
      return { turn: 75, shift: 0, scale: 0 };
    case "ChevronRight":
    case "ArrowRight":
      return { turn: 0, shift: 2, scale: 0 };
    case "Bell":
    case "Palette":
    case "Trash2":
      return { turn: -18, shift: 0, scale: 0.07 };
    case "AlertTriangle":
    case "Lock":
      return { turn: 0, shift: -1.6, scale: 0 };
    case "Loading":
      return { turn: 0, shift: 0, scale: 0 };
    default:
      return { turn: 0, shift: 0, scale: 0.17 };
  }
}
