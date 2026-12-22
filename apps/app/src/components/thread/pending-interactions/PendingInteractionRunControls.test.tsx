// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguageContext } from "@/lib/i18n";
import { PendingInteractionRunControls } from "./PendingInteractionRunControls";

afterEach(cleanup);

describe("PendingInteractionRunControls", () => {
  it("переносит кнопку и не обрезает число запросов", () => {
    const onStop = vi.fn();
    render(
      <LanguageContext.Provider value="ru">
        <PendingInteractionRunControls
          interactionCount={12}
          isStopping={false}
          onStop={onStop}
        />
      </LanguageContext.Provider>,
    );
    const count = screen.getByText(/12/u);
    expect(count.classList.contains("truncate")).toBe(false);
    expect(count.parentElement?.classList.contains("flex-wrap")).toBe(true);
    fireEvent.click(screen.getByRole("button"));
    expect(onStop).toHaveBeenCalledOnce();
  });
});
