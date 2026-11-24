// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { MobileAppSection } from "./MobileAppSection";

afterEach(cleanup);

it("описывает подключение iPhone к общему локальному серверу", () => {
  render(<MobileAppSection />);

  expect(screen.getByRole("region", { name: "Pult on iPhone" })).toBeTruthy();
  expect(screen.getByText(/your Mac’s private network URL/u)).toBeTruthy();
  expect(screen.getByText(/same server/u)).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});
