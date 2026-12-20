import {
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { observeSharedResize } from "@pult/shared-ui/lib/shared-resize-observer";

export const CONFIRM_THRESHOLD = 0.64;

type Drag = {
  id: number;
  x: number;
  y: number;
  distance: number;
};

export function useStopGesture({
  previewing,
  preview,
  confirm,
  click,
}: {
  previewing: boolean;
  preview(amount: number): void;
  confirm(): void;
  click(): void;
}) {
  const pointer = useRef<Drag | null>(null);
  const suppressClick = useRef(false);

  function cancel() {
    if (pointer.current) suppressClick.current = true;
    pointer.current = null;
    preview(0);
  }

  function measure(event: PointerEvent<HTMLButtonElement>, drag: Drag) {
    const dx = drag.x - event.clientX;
    if (Math.hypot(dx, event.clientY - drag.y) >= 4)
      suppressClick.current = true;
    return suppressClick.current
      ? Math.min(1, Math.max(0, dx / drag.distance))
      : 0;
  }

  function interrupted(event: PointerEvent<HTMLButtonElement>) {
    if (pointer.current?.id === event.pointerId) cancel();
  }

  return {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (!event.isPrimary || event.button !== 0 || pointer.current) return;
      const button = event.currentTarget;
      button.focus({ preventScroll: true });
      button.setPointerCapture(event.pointerId);
      suppressClick.current = false;
      pointer.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        distance: button.offsetWidth * 2 || 48,
      };
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      const drag = pointer.current;
      if (!drag || drag.id !== event.pointerId) return;
      const amount = measure(event, drag);
      if (suppressClick.current) preview(amount);
    },
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      const drag = pointer.current;
      if (!drag || drag.id !== event.pointerId) return;
      const amount = measure(event, drag);
      pointer.current = null;
      if (!suppressClick.current) return;
      if (amount > CONFIRM_THRESHOLD) confirm();
      else preview(0);
    },
    onLostPointerCapture: interrupted,
    onPointerCancel: interrupted,
    onBlur() {
      if (pointer.current || previewing) cancel();
    },
    onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
      if (isNonImeKey(event, "Escape") && (pointer.current || previewing)) {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        if (!pointer.current) preview(event.key === "ArrowLeft" ? 1 : 0);
      } else if (isNonImeKey(event, "Enter") || event.key === " ") {
        if (pointer.current || event.repeat) event.preventDefault();
        else {
          suppressClick.current = false;
          if (previewing) {
            event.preventDefault();
            confirm();
          }
        }
      }
    },
    onClick() {
      if (pointer.current || suppressClick.current) return;
      if (previewing) confirm();
      else click();
    },
  };
}

function linkPath(svg: SVGSVGElement) {
  const group = svg.parentElement;
  const start = group?.querySelector('[data-port-link="start"]');
  if (!start || !group) return "";
  const bounds = svg.getBoundingClientRect();
  const anchor = (button: Element) => {
    const box = button.getBoundingClientRect();
    return {
      x: box.right - bounds.left - 4,
      y: box.top + box.height / 2 - bounds.top,
    };
  };
  const from = anchor(start);
  const edge = bounds.width - 2;
  const peers = group.querySelectorAll('[data-port-link="peer"]');
  const curves = Array.from(peers, (button) => {
    const to = anchor(button);
    const bend =
      Math.sign(to.y - from.y) * Math.min(16, Math.abs(to.y - from.y) / 3);
    return `M${from.x} ${from.y} C${edge} ${from.y},${edge} ${from.y + bend},${edge} ${(from.y + to.y) / 2} S${edge} ${to.y},${to.x} ${to.y}`;
  });
  return curves.join(" ");
}

export function PortLinks({ amount }: { amount: number }) {
  const path = useRef<SVGPathElement>(null);
  useLayoutEffect(() => {
    const line = path.current;
    if (line?.ownerSVGElement)
      line.setAttribute("d", linkPath(line.ownerSVGElement));
  });
  useLayoutEffect(() => {
    const line = path.current;
    const svg = line?.ownerSVGElement;
    if (!line || !svg) return;
    return observeSharedResize(svg, {
      read: () => linkPath(svg),
      write: (d) => line.setAttribute("d", d),
    });
  }, []);
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full text-timeline-accent"
      opacity={amount}
    >
      <path
        ref={path}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
      />
    </svg>
  );
}
