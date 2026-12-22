// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Switch } from "./switch";

afterEach(() => {
  cleanup();
});

it("расширяет зону нажатия маленького переключателя псевдоэлементом без изменения размера", () => {
  render(<Switch checked={false} aria-label="Wrap lines" />);

  const classes = screen.getByRole("switch", { name: "Wrap lines" }).classList;
  expect([...classes]).toEqual(
    expect.arrayContaining([
      "relative",
      "h-4",
      "w-7",
      "after:absolute",
      "after:inset-x-0",
      "after:-inset-y-[5px]",
    ]),
  );
});
