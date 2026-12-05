// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CompactViewportOverrideProvider } from "./hooks/use-compact-viewport";
import { DropdownMenuItem } from "./dropdown-menu";
import {
  ListViewMenu,
  ListViewMenuCheckItem,
  ListViewMenuSection,
  ListViewSortItems,
  type ListViewSortDirection,
} from "./list-view-menu";

afterEach(cleanup);

const SORTS = [
  { value: "updated", label: "Updated", direction: "descending" },
  { value: "name", label: "Name", direction: "ascending" },
] as const;

function Harness({
  compact = false,
  onTrailing = () => {},
}: {
  compact?: boolean;
  onTrailing?: () => void;
}) {
  const [sort, setSort] = useState<"updated" | "name">("updated");
  const [direction, setDirection] = useState<
    ListViewSortDirection | "default"
  >("default");
  const [grouped, setGrouped] = useState(true);
  return (
    <CompactViewportOverrideProvider isCompactViewport={compact}>
      <ListViewMenu
        label="Items"
        pages={[
          {
            id: "organize",
            label: "Organize",
            icon: "Layers",
            render: () => (
              <ListViewMenuSection label="Groups">
                <ListViewMenuCheckItem
                  checked={grouped}
                  onToggle={() => setGrouped(!grouped)}
                >
                  By owner
                </ListViewMenuCheckItem>
              </ListViewMenuSection>
            ),
          },
          {
            id: "sort",
            label: "Sort by",
            icon: "ArrowUpDown",
            render: () => (
              <ListViewSortItems
                options={SORTS}
                value={sort}
                direction={direction}
                onChange={(value, next) => {
                  setSort(value);
                  if (next !== null) setDirection(next);
                }}
              />
            ),
          },
        ]}
        trailing={
          <DropdownMenuItem onSelect={onTrailing}>Refresh</DropdownMenuItem>
        }
      />
    </CompactViewportOverrideProvider>
  );
}

async function openMenu() {
  fireEvent.keyDown(screen.getByRole("button", { name: "Items actions" }), {
    key: "Enter",
  });
  await screen.findByRole("menuitem", { name: "Organize" });
}

async function openSubmenu(label: string) {
  fireEvent.keyDown(screen.getByRole("menuitem", { name: label }), {
    key: "ArrowRight",
  });
}

describe("ListViewMenu", () => {
  it("показывает страницы подменю и дополнительные пункты в порядке списка тредов", async () => {
    render(<Harness />);
    await openMenu();
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Organize", "Sort by", "Refresh"]);
  });

  it("переключает флажок группировки, не закрывая меню", async () => {
    render(<Harness />);
    await openMenu();
    await openSubmenu("Organize");
    const toggle = await screen.findByRole("menuitemcheckbox", {
      name: "By owner",
    });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle);
    expect(
      screen
        .getByRole("menuitemcheckbox", { name: "By owner" })
        .getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("повторный выбор активной сортировки меняет направление", async () => {
    render(<Harness />);
    await openMenu();
    await openSubmenu("Sort by");
    const updated = await screen.findByRole("menuitemradio", {
      name: "Updated, descending. Sort ascending",
    });
    expect(updated.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(updated);
    await screen.findByRole("menuitemradio", {
      name: "Updated, ascending. Sort descending",
    });
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Name" }));
    const name = await screen.findByRole("menuitemradio", {
      name: "Name, ascending. Sort descending",
    });
    expect(name.getAttribute("aria-checked")).toBe("true");
  });

  it("сортировка без направления ставит галочку вместо стрелки", async () => {
    const onChange = vi.fn();
    render(
      <ListViewMenu
        label="Plain"
        pages={[
          {
            id: "sort",
            label: "Sort by",
            icon: "ArrowUpDown",
            render: () => (
              <ListViewSortItems
                options={[
                  { value: "a", label: "First" },
                  { value: "b", label: "Second" },
                ]}
                value="a"
                direction={null}
                onChange={onChange}
              />
            ),
          },
        ]}
      />,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Plain actions" }), {
      key: "Enter",
    });
    await screen.findByRole("menuitem", { name: "Sort by" });
    await openSubmenu("Sort by");
    const first = await screen.findByRole("menuitemradio", { name: "First" });
    expect(first.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Second" }));
    expect(onChange).toHaveBeenCalledWith("b", null);
  });

  it("на компактном экране открывает страницу вместо подменю и возвращается назад", async () => {
    render(<Harness compact />);
    fireEvent.click(screen.getByRole("button", { name: /^Items actions/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sort by" }));
    await screen.findByRole("menuitem", { name: "Back" });
    expect(screen.queryByRole("menuitem", { name: "Refresh" })).toBeNull();
    expect(
      screen.getAllByRole("menuitemradio").map((item) => item.textContent),
    ).toEqual(["Updated, descending. Sort ascending", "Name"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Back" }));
    await screen.findByRole("menuitem", { name: "Refresh" });
  });
});

