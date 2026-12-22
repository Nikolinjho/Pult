const ICON_TIME_SCALE = 2.5;
const iconSelector =
  "[data-icon-root], svg[viewBox='0 0 24 24'], svg[viewBox='0 0 16 16'], svg[viewBox='0 0 20 20']";
const controlSelector = [
  "button",
  "a[href]",
  "summary",
  "label",
  "[data-tree-row]",
  "[role=button]",
  "[role=link]",
  "[role=option]",
  "[role=tab]",
  "[role=switch]",
  "[role=checkbox]",
  "[role=menuitem]",
  "[role=menuitemcheckbox]",
  "[role=menuitemradio]",
  "[role=radio]",
  "[role=treeitem]",
  "[role=combobox]",
  "[data-slot=command-item]",
].join(",");
const skip =
  "[disabled], [aria-disabled=true], [inert], [data-nav-rail-badge], [data-icon-pending], .animate-spin, .motion-safe\\:animate-spin, [data-icon=Spinner], [data-icon=Loading]";

type Play = (
  element: Element,
  frames: Keyframe[],
  duration: number,
  delay: number,
) => void;

function animateDetails(icon: Element, play: Play) {
  const name = icon.getAttribute("data-icon") ?? "";
  const parts =
    icon instanceof SVGSVGElement
      ? Array.from(icon.children).filter((el) =>
          el.matches("path,circle,rect,line,polyline,polygon,ellipse"),
        )
      : [];
  const move = (
    target: Element,
    steps: string[],
    duration = 510,
    delay = 0,
    origin = "50% 50%",
  ) => {
    play(
      target,
      steps.map((transform): Keyframe =>
        target === icon && origin === "50% 50%"
          ? { transform, composite: "add" }
          : {
              transform,
              transformOrigin: origin,
              transformBox: target === icon ? "border-box" : "fill-box",
            },
      ),
      duration,
      delay,
    );
  };
  const nudge = (peak: string, target = icon, duration = 420) =>
    move(target, ["none", peak, "none"], duration);
  const pop = (part: Element) =>
    move(
      part,
      ["scale(.55) rotate(-90deg)", "scale(1.38) rotate(9deg)", "none"],
      450,
    );
  const bounce = () =>
    move(
      icon,
      [
        "none",
        "translateY(-13%) scale(1.12)",
        "translateY(4%) scale(.97)",
        "none",
      ],
      460,
    );
  const draw = (part: Element, i: number) => {
    if (!(part instanceof SVGElement)) return;
    const length =
      typeof SVGGeometryElement !== "undefined" &&
      part instanceof SVGGeometryElement &&
      typeof part.getTotalLength === "function"
        ? part.getTotalLength()
        : 0;
    if (!length) {
      move(part, ["none", "scale(1.22)", "none"], 380, i * 110);
      return;
    }
    const strokeDasharray = String(length);
    play(
      part,
      [
        { strokeDasharray, strokeDashoffset: length },
        { strokeDasharray, strokeDashoffset: 0 },
      ],
      380,
      i * 110,
    );
  };
  const [first, second] = parts;
  const last = parts.at(-1);
  if (!first) return bounce();
  switch (name) {
    case "MessageCirclePlus":
    case "MessageSquarePlus":
    case "SectionAdd":
    case "FolderPlus":
    case "UserRoundPlus":
    case "Plus":
    case "DiffAdded":
      return pop(last ?? icon);
    case "Search":
    case "ZoomIn":
    case "ZoomOut":
      nudge("translate(-8%,-8%) scale(1.17)", second ?? icon, 510);
      return nudge("translate(40%,38%)", first);
    case "Plug02":
      move(first, ["none", "translateY(-125%)", "translateY(25%)", "none"]);
      return nudge("translateY(-18%)", second ?? icon, 510);
    case "Zap":
      return move(
        icon,
        [
          "none",
          "translate(-6%,10%) scale(.8)",
          "translate(6%,-11%) scale(1.22)",
          "none",
        ],
        480,
      );
    case "ListTodo":
      return parts.slice(-2).forEach(draw);
    case "Check":
    case "CircleCheck":
    case "SecurityCheck":
      return draw(last ?? first, 0);
    case "FolderOpen":
    case "Folder02":
      return move(
        second ?? icon,
        ["none", "skewX(-11deg) scaleY(.65)", "none"],
        510,
        0,
        "50% 100%",
      );
    case "Repeat":
      return move(icon, ["rotate(0deg)", "rotate(180deg)"], 610);
    case "BellDot":
    case "Megaphone02":
      return move(
        icon,
        ["none", "rotate(16deg)", "rotate(-12deg)", "rotate(5deg)", "none"],
        620,
        0,
        "50% 12%",
      );
    case "Settings":
      return move(icon, ["rotate(-45deg)", "rotate(0deg)"], 470);
    case "RotateCcw":
      return move(icon, ["none", "rotate(-360deg)"], 610);
    case "ArrowReloadHorizontal":
    case "FolderSync":
      return move(icon, ["none", "rotate(360deg)"], 650);
    case "Copy":
      nudge("translate(-10%,-10%)", second ?? icon);
      return nudge("translate(12%,12%)", first);
    case "Trash2":
      return nudge("translateY(-45%) rotate(-12deg)", second ?? icon);
    case "Clock":
    case "TimeSchedule":
      return move(
        name === "Clock" ? (second ?? icon) : first,
        ["none", "rotate(65deg)", "none"],
        570,
        0,
        "0% 64%",
      );
    case "Eye":
    case "EyeOff":
      return move(icon, ["none", "scaleY(.13)", "scaleY(1.09)", "none"], 390);
    case "PanelLeft":
    case "PanelRight":
    case "PanelBottom":
      return parts
        .slice(1)
        .forEach((part) =>
          nudge(
            name === "PanelBottom"
              ? "translateY(-2px)"
              : name === "PanelLeft"
                ? "translateX(2px)"
                : "translateX(-2px)",
            part,
          ),
        );
    case "ChartColumn":
      return parts
        .slice(0, 3)
        .forEach((part, i) =>
          move(
            part,
            ["scaleY(.23)", "scaleY(1.14)", "none"],
            410,
            i * 60,
            "50% 100%",
          ),
        );
    case "Terminal":
    case "ComputerTerminal01":
      nudge("translateX(25%)", first);
      if (second)
        play(
          second,
          [{ opacity: 1 }, { opacity: 0.05 }, { opacity: 1 }],
          330,
          120,
        );
      return;
    case "Download":
    case "Archive":
    case "ArrowDown":
    case "ChevronDown":
    case "ChevronsDown":
    case "CornerDownLeft":
    case "CornerDownRight":
      return nudge("translateY(16%)");
    case "ArrowUp":
    case "ChevronUp":
    case "ChevronsUp":
    case "ArchiveRestore":
      return nudge("translateY(-16%)");
    case "ArrowRight":
    case "ChevronRight":
    case "ArrowTurnForward":
    case "Play":
    case "SectionMove":
      return nudge("translateX(16%)");
    case "ArrowLeft":
    case "ChevronLeft":
    case "ArrowTurnBackward":
      return nudge("translateX(-16%)");
    case "ArrowUpRight":
    case "ExternalLink":
    case "Sent":
    case "Edit":
    case "EditFile":
    case "FolderEdit":
      return nudge("translate(12%,-12%)");
    case "Maximize2":
    case "Target":
      return nudge("scale(1.22)");
    case "Minimize2":
    case "CircleArrowShrink":
      return nudge("scale(.78)");
    case "CircleX":
    case "X":
    case "ClosePluginPane":
    case "CloseThreadPane":
      return move(
        last ?? first,
        ["rotate(-60deg) scale(.7)", "rotate(10deg)", "none"],
        420,
      );
    case "Server":
      return parts
        .slice(2)
        .forEach((part, i) =>
          play(
            part,
            [{ opacity: 1 }, { opacity: 0.12 }, { opacity: 1 }],
            330,
            i * 75,
          ),
        );
    case "Layers":
    case "AlignLeft":
    case "ListView":
    case "FileText":
    case "GridView":
    case "LayoutList":
    case "DragDropHorizontal":
    case "DragDropVertical":
    case "ListBullets":
      return parts
        .slice(0, name === "FileText" ? 2 : 6)
        .forEach((part, i) =>
          move(part, ["none", "translateX(1.6px)", "none"], 310, i * 45),
        );
    case "Star":
    case "Palette":
    case "Puzzle":
    case "Pin":
    case "PinOff":
    case "Paperclip":
    case "Bug":
    case "Explore":
    case "Toolbox":
    case "ToolCase":
      return move(
        icon,
        ["none", "rotate(-15deg) scale(1.11)", "rotate(6deg)", "none"],
        490,
      );
    case "AlertCircle":
    case "AlertTriangle":
    case "Unavailable":
    case "DiffConflict":
    case "Lock":
    case "Limitation":
      return move(
        icon,
        [
          "none",
          "translateX(-9%)",
          "translateX(8%)",
          "translateX(-4%)",
          "none",
        ],
        420,
      );
    case "MoreHorizontal":
    case "Minus":
      return nudge("scaleX(1.23) scaleY(.9)");
    case "SlidersHorizontal":
      return parts
        .slice(2, 5)
        .forEach((part, i) =>
          nudge(i === 1 ? "translateX(-2px)" : "translateX(2px)", part),
        );
    default:
      if (
        /^(Git|ChildThread|Fork|Workflow|Brain|Ai|Bot|Keyboard|Filter|Sort|List|TextWrap|Code|ElectricPlugs)/.test(
          name,
        ) &&
        parts.length > 1
      ) {
        return parts
          .slice(-4)
          .forEach((part, i) =>
            move(
              part,
              ["none", "scale(1.19) translateY(-1px)", "none"],
              355,
              i * 55,
            ),
          );
      }
      if (
        /^(Folder|File|Message|SideChat|Mail|News|Cloud|AppWindow|Browser|Laptop|Smartphone|Calendar|User|Info|CircleQuestion|Home)/.test(
          name,
        ) &&
        last &&
        last !== first
      )
        return move(
          last,
          ["none", "translateY(-2px) scale(1.12)", "translateY(.5px)", "none"],
          460,
        );
      return bounce();
  }
}

function iconFor(target: Element) {
  const direct = target.closest(iconSelector);
  const control = target.closest(controlSelector);
  const icon =
    direct?.closest("[data-icon-root]") ??
    direct ??
    control?.querySelector(iconSelector);
  if (!icon || icon.closest(skip)) return null;
  if (!direct && icon.closest(controlSelector) !== control) return null;
  if (!icon.hasAttribute("data-icon-root")) {
    if (
      !control ||
      icon.closest("svg svg, [role=chart], pre, .recharts-wrapper")
    )
      return null;
    const box = icon.getBoundingClientRect();
    if (box.width > 40 || box.height > 40) return null;
  }
  return icon;
}

export function installIconMotion(doc: Document) {
  const media = doc.defaultView?.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  );
  const animations = new Set<Animation>();
  let recent = new WeakMap<Element, number>();
  const cancel = () => {
    for (const animation of animations) animation.cancel();
    animations.clear();
    recent = new WeakMap();
  };
  const start = (event: Event) => {
    if (media?.matches || !(event.target instanceof Element)) return;
    const el = event.target;
    if ("pointerType" in event && event instanceof PointerEvent) {
      if (event.type === "pointerover") {
        if (event.buttons || event.pointerType === "touch") return;
        if (
          event.relatedTarget instanceof Node &&
          el.contains(event.relatedTarget)
        )
          return;
      } else if (event.pointerType === "mouse" || event.button !== 0) return;
    } else if (!el.matches(":focus-visible")) return;
    const icon = iconFor(el);
    if (!icon || typeof icon.animate !== "function") return;
    if (
      "relatedTarget" in event &&
      event.relatedTarget instanceof Element &&
      iconFor(event.relatedTarget) === icon
    )
      return;
    if (event.timeStamp < (recent.get(icon) ?? -Infinity)) return;
    animateDetails(icon, (part, frames, baseDuration, baseDelay) => {
      const duration = baseDuration * ICON_TIME_SCALE;
      const delay = baseDelay * ICON_TIME_SCALE;
      recent.set(
        icon,
        Math.max(recent.get(icon) ?? 0, event.timeStamp + delay + duration),
      );
      const animation = part.animate(frames, {
        duration,
        delay,
        fill: "backwards",
        easing: "cubic-bezier(.23,.75,.32,1)",
      });
      animations.add(animation);
      const release = () => animations.delete(animation);
      animation.onfinish = release;
      animation.oncancel = release;
    });
  };
  doc.addEventListener("pointerover", start, true);
  doc.addEventListener("pointerdown", start, true);
  doc.addEventListener("focusin", start, true);
  doc.addEventListener("dragstart", cancel, true);
  media?.addEventListener("change", cancel);
  return () => {
    doc.removeEventListener("pointerover", start, true);
    doc.removeEventListener("pointerdown", start, true);
    doc.removeEventListener("focusin", start, true);
    doc.removeEventListener("dragstart", cancel, true);
    media?.removeEventListener("change", cancel);
    cancel();
  };
}
