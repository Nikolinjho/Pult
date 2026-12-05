// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  CheckboxFilterPicker,
  checkboxFilterSummary,
  filterCheckboxOptions,
  toggleCheckboxFilterValue,
  type CheckboxFilterSelection,
} from "./checkbox-filter-picker";

afterEach(cleanup);

const OPTIONS = [
  { value: "a", label: "Alpha", detail: "team/alpha" },
  { value: "b", label: "Bravo", detail: "team/bravo" },
  { value: "c", label: "Charlie", detail: "other/charlie" },
];

const LABELS = {
  all: "All items",
  none: "No items",
  many: (count: number) => `${count} items`,
};

describe("toggleCheckboxFilterValue", () => {
  it("снятие флажка при «все» оставляет остальные значения", () => {
    expect(toggleCheckboxFilterValue(null, OPTIONS, "b")).toEqual(["a", "c"]);
  });

  it("выбор последнего недостающего значения возвращает «все»", () => {
    expect(toggleCheckboxFilterValue(["a", "c"], OPTIONS, "b")).toBeNull();
  });

  it("снимает единственное выбранное значение до пустого списка", () => {
    expect(toggleCheckboxFilterValue(["a"], OPTIONS, "a")).toEqual([]);
  });
});

describe("filterCheckboxOptions", () => {
  it("ищет по названию и подробностям без учёта регистра, все слова сразу", () => {
    expect(
      filterCheckboxOptions(OPTIONS, "TEAM br").map((option) => option.value),
    ).toEqual(["b"]);
    expect(filterCheckboxOptions(OPTIONS, "  ")).toHaveLength(3);
    expect(filterCheckboxOptions(OPTIONS, "zulu")).toEqual([]);
  });
});

describe("checkboxFilterSummary", () => {
  it("называет одно значение по имени и считает несколько", () => {
    expect(checkboxFilterSummary(null, OPTIONS, LABELS)).toBe("All items");
    expect(checkboxFilterSummary([], OPTIONS, LABELS)).toBe("No items");
    expect(checkboxFilterSummary(["c"], OPTIONS, LABELS)).toBe("Charlie");
    expect(checkboxFilterSummary(["a", "c"], OPTIONS, LABELS)).toBe("2 items");
  });

  it("не считает исчезнувшие значения выбранными", () => {
    expect(checkboxFilterSummary(["gone"], OPTIONS, LABELS)).toBe("No items");
  });
});

function Harness() {
  const [selection, setSelection] = useState<CheckboxFilterSelection>(null);
  return (
    <>
      <CheckboxFilterPicker
        label="Items"
        allLabel="All items"
        triggerLabel={checkboxFilterSummary(selection, OPTIONS, LABELS)}
        options={OPTIONS}
        selection={selection}
        onChange={setSelection}
      />
      <output>{selection === null ? "all" : selection.join(",")}</output>
    </>
  );
}

async function openPicker() {
  fireEvent.click(screen.getByRole("button", { name: "Filter by items" }));
  return screen.findByRole("textbox", { name: "Search items" });
}

describe("CheckboxFilterPicker", () => {
  it("показывает поиск и флажки, переключение не закрывает список", async () => {
    render(<Harness />);
    await openPicker();
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes.map((box) => box.textContent)).toEqual([
      "All items",
      "Alphateam/alpha",
      "Bravoteam/bravo",
      "Charlieother/charlie",
    ]);
    expect(boxes.every((box) => box.getAttribute("aria-checked") === "true"))
      .toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /Bravo/ }));
    expect(screen.getByRole("status").textContent).toBe("a,c");
    expect(
      screen.getByRole("checkbox", { name: "All items" }).getAttribute(
        "aria-checked",
      ),
    ).toBe("false");
    expect(screen.getByRole("textbox", { name: "Search items" })).toBeTruthy();
  });

  it("ввод фильтрует список и Enter переключает первое совпадение", async () => {
    render(<Harness />);
    const search = await openPicker();
    fireEvent.change(search, { target: { value: "char" } });
    await screen.findByRole("checkbox", { name: /Charlie/ });
    expect(screen.queryByRole("checkbox", { name: "All items" })).toBeNull();
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.getByRole("status").textContent).toBe("a,b");
  });

  it("сообщает, что ничего не найдено", async () => {
    render(<Harness />);
    const search = await openPicker();
    fireEvent.change(search, { target: { value: "zulu" } });
    await screen.findByText("No matches.");
  });

  it("строка «все» снимает все флажки и возвращает их обратно", async () => {
    render(<Harness />);
    await openPicker();
    fireEvent.click(screen.getByRole("checkbox", { name: "All items" }));
    expect(screen.getByRole("status").textContent).toBe("");
    expect(
      screen.getByRole("button", { name: "Filter by items" }).textContent,
    ).toContain("No items");
    fireEvent.click(screen.getByRole("checkbox", { name: "All items" }));
    expect(screen.getByRole("status").textContent).toBe("all");
  });
});
