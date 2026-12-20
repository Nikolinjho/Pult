import { APP_OVERLAY_LAYER } from "@/components/ui/app-overlay-layers";

export function animateSettingsSearchFrame(
  source: DOMRect | null,
  row: HTMLElement,
) {
  if (
    !source ||
    !source.width ||
    !source.height ||
    !row.animate ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;

  const rect = row.getBoundingClientRect();
  if (!rect.width || !rect.height) return;

  const frame = document.createElement("div");
  frame.setAttribute("aria-hidden", "true");
  frame.className = "pult-settings-search-frame";
  Object.assign(frame.style, {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    zIndex: String(APP_OVERLAY_LAYER.toast - 1),
  });
  document.body.append(frame);

  const dx = source.left + source.width / 2 - rect.left - rect.width / 2;
  const dy = source.top + source.height / 2 - rect.top - rect.height / 2;
  const animation = frame.animate(
    [
      {
        transform: `translate(${dx}px, ${dy}px) scale(${source.width / rect.width}, ${source.height / rect.height})`,
        opacity: 0.8,
        easing: "cubic-bezier(.45, 0, .15, 1)",
      },
      { transform: "none", opacity: 1, offset: 0.55 },
      { transform: "scale(1.015, 1.1)", opacity: 0.75, offset: 0.73 },
      { transform: "none", opacity: 0 },
    ],
    { duration: 720, fill: "both" },
  );
  animation.onfinish = () => frame.remove();
  return () => {
    animation.cancel();
    frame.remove();
  };
}
