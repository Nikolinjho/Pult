import {
  PULT_DESKTOP_MAX_ZOOM_PERCENT,
  PULT_DESKTOP_MIN_ZOOM_PERCENT,
  type PultDesktopZoomCommand,
} from "@pult/desktop-contract";

const ZOOM_STEP_PERCENT = 10;

export function nextZoomFactor(
  zoomFactor: number,
  command: PultDesktopZoomCommand,
): number {
  if (command === "reset") {
    return 1;
  }
  const step = command === "in" ? ZOOM_STEP_PERCENT : -ZOOM_STEP_PERCENT;
  const percent =
    Math.round((zoomFactor * 100 + step) / ZOOM_STEP_PERCENT) *
    ZOOM_STEP_PERCENT;
  return (
    Math.min(
      PULT_DESKTOP_MAX_ZOOM_PERCENT,
      Math.max(PULT_DESKTOP_MIN_ZOOM_PERCENT, percent),
    ) / 100
  );
}
