// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import {
  ExecutionControls,
  type ExecutionControlsProps,
} from "./ExecutionControls";
import { ModelReasoningMenu } from "@/components/pickers/ModelReasoningMenuSplit";

function makeExecutionControlsProps(
  providerOnChange?: (value: string) => void,
): ExecutionControlsProps {
  return {
    provider: {
      options: [
        { value: "codex", label: "Codex" },
        { value: "claude", label: "Claude Code" },
      ],
      selectedId: "codex",
      onChange: providerOnChange,
      hasMultiple: true,
    },
    model: {
      active: null,
      selected: "gpt-5",
      options: [{ value: "gpt-5", label: "GPT-5" }],
      moreOptions: [],
      isLoading: false,
      loadFailed: false,
      loadError: null,
      onChange: vi.fn(),
    },
    reasoning: {
      value: "medium",
      options: [{ value: "medium", label: "Medium" }],
      isLoading: false,
      onChange: vi.fn(),
    },
  };
}

function renderExecutionControls(props: ExecutionControlsProps) {
  const { wrapper } = createQueryClientTestHarness();
  return render(<ExecutionControls {...props} />, { wrapper });
}

await ModelReasoningMenu.preload();

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ExecutionControls", () => {
  it("показывает крупную иконку единственного провайдера ещё до выбора модели", () => {
    const props = makeExecutionControlsProps();
    renderExecutionControls({
      ...props,
      prominent: true,
      provider: {
        selectedId: "luma",
        options: [
          {
            value: "luma",
            label: "Luma",
            icon: ({ className }) => (
              <svg role="img" aria-label="Luma" className={className} />
            ),
          },
        ],
      },
      model: { ...props.model, selected: "" },
    });

    const picker = screen.getByRole("button", {
      name: /^Models for Luma/,
    });
    expect(
      screen
        .getByRole("button", { name: "Select Luma" })
        .getAttribute("aria-haspopup"),
    ).toBeNull();
    expect(screen.getByRole("img", { name: "Luma" }).classList).toContain(
      "size-6",
    );
    expect(picker.getAttribute("aria-haspopup")).toBe("dialog");
    expect(picker.getAttribute("aria-label")).toBe(
      "Models for Luma: Select model",
    );
    const card = picker.parentElement!;
    expect(card.classList).toContain("w-fit");
    expect(card.classList).toContain("min-w-40");
    expect(card.classList).toContain("max-w-[min(16rem,100%)]");
    expect(card.classList).not.toContain("w-40");
  });

  it("выбирает провайдера без меню и открывает список моделей по стрелке", async () => {
    const onChange = vi.fn();
    const props = makeExecutionControlsProps(onChange);
    const provider = {
      ...props.provider,
      selectedId: "luma",
      options: [
        { value: "luma", label: "Luma", localModel: props.model.selected },
        { value: "nori", label: "Nori", localModel: "amber" },
      ],
    };
    const { rerender } = renderExecutionControls({
      ...props,
      prominent: true,
      provider,
    });
    const labels = () =>
      screen
        .getAllByRole("button", { name: /^Select / })
        .map((button) => button.textContent);
    const initialLabels = labels();
    expect(initialLabels[0]).toContain(props.model.options[0]!.label);
    expect(initialLabels[1]).toContain("Amber");

    fireEvent.click(
      screen.getByRole("button", { name: "Select Nori", pressed: false }),
    );
    expect(onChange).toHaveBeenCalledExactlyOnceWith("nori");
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender(
      <ExecutionControls
        {...props}
        prominent
        provider={{ ...provider, selectedId: "nori" }}
        model={{
          ...props.model,
          selected: "amber",
          options: [
            { value: "amber", label: "Amber" },
            { value: "fern", label: "Fern" },
          ],
        }}
      />,
    );
    expect(labels()).toEqual(initialLabels);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Select Nori", pressed: true }),
    );
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: /^Models for Nori/, expanded: false }),
    );
    expect(
      screen.getByRole("button", {
        name: /^Models for Nori/,
        expanded: true,
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /^Models for Luma/, expanded: false }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /^Provider, model and reasoning/ }),
    ).toBeNull();
    expect(
      screen.getByRole("dialog").querySelector('[aria-label="Luma"]'),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: props.model.options[0]!.label }),
    ).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Fern" }));
    expect(props.model.onChange).toHaveBeenCalledExactlyOnceWith("fern");
  });

  it("hides provider tabs when the provider is locked", () => {
    renderExecutionControls(makeExecutionControlsProps());

    fireEvent.click(
      screen.getByRole("button", {
        name: /^Provider, model and reasoning/,
      }),
    );

    expect(screen.queryByText("Model")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Claude Code" })).toBeNull();
  });

  it("shows provider tabs when provider changes are allowed", () => {
    renderExecutionControls(makeExecutionControlsProps(vi.fn()));

    fireEvent.click(
      screen.getByRole("button", {
        name: /^Provider, model and reasoning/,
      }),
    );

    expect(
      screen.queryByRole("button", { name: "Claude Code" }),
    ).not.toBeNull();
  });

  it("keeps showing the known model when model options fail to load", () => {
    const props = makeExecutionControlsProps();
    renderExecutionControls({
      ...props,
      model: {
        ...props.model,
        active: { model: "o4-mini" },
        options: [],
        loadFailed: true,
        loadError: { providerId: "codex", code: "failed", detail: null },
      },
    });

    const trigger = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });

    expect(trigger.textContent).toContain("o4-mini");
    expect(trigger.textContent).not.toContain("Failed to load models");
  });
});
