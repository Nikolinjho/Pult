import { Component, createRef, type ReactNode, type RefObject } from "react";
import type {
  AppNotification,
  NotificationCenterState,
} from "@/lib/notifications/notification-store";

interface NotificationListProps {
  open: boolean;
  filter: NotificationCenterState["filter"];
  activeFilter: RefObject<HTMLButtonElement | null>;
  items: readonly AppNotification[];
  reducedMotion: boolean;
  children: ReactNode;
}

interface ListSnapshot {
  height: number;
  scrollTop: number;
  focusedIndex: number;
  positions: Map<Element, number>;
}

const transition = { duration: 210, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" };

function rowPositions(list: HTMLUListElement) {
  const { top, bottom } = list.getBoundingClientRect();
  const positions = new Map<Element, number>();
  for (const row of list.children) {
    const rect = row.getBoundingClientRect();
    if (rect.top >= bottom) break;
    if (rect.bottom > top) positions.set(row, rect.top - top);
  }
  return positions;
}

export class NotificationList extends Component<NotificationListProps> {
  private list = createRef<HTMLUListElement>();
  private scroll: Partial<Record<NotificationCenterState["filter"], number>> =
    {};
  private animations: Animation[] = [];

  getSnapshotBeforeUpdate(
    previous: NotificationListProps,
  ): ListSnapshot | null {
    const list = this.list.current;
    const { items, filter, open, reducedMotion } = this.props;
    if (!list || !open || !previous.open) return null;
    if (
      previous.filter === filter &&
      previous.items.length === items.length &&
      previous.items.every((item, index) => item.id === items[index].id)
    ) {
      return null;
    }

    return {
      height: list.offsetHeight,
      scrollTop: list.scrollTop,
      focusedIndex: list.contains(document.activeElement)
        ? Array.from(list.children).findIndex((row) =>
            row.contains(document.activeElement),
          )
        : -1,
      positions: reducedMotion ? new Map() : rowPositions(list),
    };
  }

  componentDidUpdate(
    previous: NotificationListProps,
    _state: unknown,
    before: ListSnapshot | null,
  ) {
    const list = this.list.current;
    const { filter, open, reducedMotion, activeFilter } = this.props;
    if (!open || reducedMotion || before) this.cancelTransitions();
    if (!list || !before) return;

    const switched = previous.filter !== filter;
    if (switched) {
      this.scroll[previous.filter] = before.scrollTop;
      list.scrollTop = this.scroll[filter] ?? before.scrollTop;
    }
    if (before.focusedIndex >= 0 && !list.contains(document.activeElement)) {
      const index = Math.min(before.focusedIndex, list.childElementCount - 1);
      const target =
        list.children[index]?.querySelector<HTMLButtonElement>(
          "[data-toggle-read]",
        ) ?? activeFilter.current;
      target?.focus({ preventScroll: true });
      if (target && list.contains(target)) {
        const bounds = list.getBoundingClientRect();
        const button = target.getBoundingClientRect();
        if (button.top < bounds.top || button.bottom > bounds.bottom) {
          target.scrollIntoView({ block: "nearest" });
        }
      }
    }
    if (reducedMotion || !list.animate) return;

    const height = list.offsetHeight;
    const positions = rowPositions(list);
    if (before.height !== height && list.scrollTop === 0) {
      this.animations.push(
        list.animate(
          [{ height: `${before.height}px` }, { height: `${height}px` }],
          transition,
        ),
      );
    }
    for (const [row, top] of positions) {
      const from = before.positions.get(row);
      if (from === top && !switched) continue;
      const delta =
        from === undefined ? 10 : Math.max(-96, Math.min(96, from - top));
      const x = switched ? (filter === "unread" ? 10 : -10) : 0;
      this.animations.push(
        row.animate(
          [
            {
              transform: `translate(${x}px, ${delta}px)`,
              opacity: from === undefined ? 0 : 0.65,
            },
            { transform: "none", opacity: 1 },
          ],
          transition,
        ),
      );
    }
  }

  private cancelTransitions() {
    for (const animation of this.animations) animation.cancel();
    this.animations = [];
  }

  componentWillUnmount() {
    this.cancelTransitions();
  }

  render() {
    return (
      <ul
        ref={this.list}
        role={this.props.items.length === 0 ? "presentation" : undefined}
        className="max-h-[min(60vh,26rem)] divide-y divide-border overflow-x-hidden overflow-y-auto"
      >
        {this.props.children}
      </ul>
    );
  }
}
