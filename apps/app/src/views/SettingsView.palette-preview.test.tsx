// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultAppTheme } from "@pult/domain";
import { CompactViewportOverrideProvider } from "@pult/shared-ui/hooks/use-compact-viewport";
import { AppearanceSettingsSection } from "./SettingsView";

afterEach(async () => {
  cleanup();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
});

function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      {children}
    </QueryClientProvider>
  );
}

function CompactViewport({ children }: { children: ReactNode }) {
  return (
    <Providers>
      <CompactViewportOverrideProvider isCompactViewport>
        {children}
      </CompactViewportOverrideProvider>
    </Providers>
  );
}

function renderSection({ compact = false } = {}) {
  const onAppearanceThemeChange = vi.fn();
  const onAppearanceThemePrefetch = vi.fn();
  const onAppearanceThemePreview = vi.fn();
  render(
    <AppearanceSettingsSection
      appearance={defaultAppTheme}
      appearanceDisabled={false}
      customThemes={["mine"]}
      pluginThemes={[
        {
          id: "plugin:pack:ocean",
          pluginId: "pack",
          name: "Ocean",
          description: null,
        },
      ]}
      faviconColor="default"
      onAppearanceThemeChange={onAppearanceThemeChange}
      onAppearanceThemePrefetch={onAppearanceThemePrefetch}
      onAppearanceThemePreview={onAppearanceThemePreview}
      onCreatePalette={vi.fn()}
      onFaviconColorChange={vi.fn()}
      onThemePreferenceChange={vi.fn()}
      themePreference="system"
    />,
    { wrapper: compact ? CompactViewport : Providers },
  );
  return {
    onAppearanceThemeChange,
    onAppearanceThemePrefetch,
    onAppearanceThemePreview,
  };
}

async function openPaletteMenu() {
  fireEvent.pointerDown(screen.getByRole("button", { name: /^Palette: /u }), {
    button: 0,
  });
  return screen.findByRole("menu");
}

describe("palette hover preview", () => {
  it("prefetches every palette when the menu opens", async () => {
    const { onAppearanceThemePrefetch } = renderSection();
    await openPaletteMenu();

    expect(onAppearanceThemePrefetch).toHaveBeenCalledTimes(1);
    expect(onAppearanceThemePrefetch).toHaveBeenCalledWith([
      "default",
      "nord",
      "dracula",
      "solarized",
      "gruvbox",
      "catppuccin",
      "mine",
      "plugin:pack:ocean",
    ]);
  });

  it("previews the highlighted palette and clears it when the highlight leaves", async () => {
    const { onAppearanceThemePreview } = renderSection();
    await openPaletteMenu();

    fireEvent.focus(screen.getByRole("menuitemradio", { name: /Nord/u }));
    expect(onAppearanceThemePreview).toHaveBeenLastCalledWith("nord");

    fireEvent.blur(screen.getByRole("menuitemradio", { name: /Nord/u }));
    expect(onAppearanceThemePreview).toHaveBeenLastCalledWith(null);

    fireEvent.focus(screen.getByRole("menuitemradio", { name: /^mine$/u }));
    expect(onAppearanceThemePreview).toHaveBeenLastCalledWith("mine");

    fireEvent.focus(screen.getByRole("menuitemradio", { name: /Ocean/u }));
    expect(onAppearanceThemePreview).toHaveBeenLastCalledWith(
      "plugin:pack:ocean",
    );
  });

  it("previews compact keyboard focus and clears it on blur or cancel", async () => {
    const { onAppearanceThemePreview } = renderSection({ compact: true });
    fireEvent.click(screen.getByRole("button", { name: /^Palette: /u }));

    const item = await screen.findByRole("menuitemradio", { name: /Nord/u });
    fireEvent.focus(item);
    expect(onAppearanceThemePreview).toHaveBeenLastCalledWith("nord");

    fireEvent.blur(item);
    expect(onAppearanceThemePreview).toHaveBeenLastCalledWith(null);

    fireEvent.focus(item);
    onAppearanceThemePreview.mockClear();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onAppearanceThemePreview).toHaveBeenCalledWith(null);
  });

  it("озвучивает выбранную палитру в имени кнопки и отмечает её в меню", async () => {
    renderSection();
    const trigger = screen.getByRole("button", { name: /^Palette: /u });
    expect(trigger.getAttribute("aria-label")).toBe(
      `Palette: ${trigger.textContent}`,
    );
    await openPaletteMenu();

    expect(
      screen
        .getAllByRole("menuitemradio")
        .filter((item) => item.getAttribute("aria-checked") === "true"),
    ).toHaveLength(1);
    expect(
      screen
        .getByRole("menuitemradio", { name: /Nord/u })
        .getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("clears the preview when the menu closes without a selection", async () => {
    const { onAppearanceThemePreview } = renderSection();
    const menu = await openPaletteMenu();

    fireEvent.focus(screen.getByRole("menuitemradio", { name: /Nord/u }));
    onAppearanceThemePreview.mockClear();
    fireEvent.keyDown(menu, { key: "Escape" });

    expect(onAppearanceThemePreview).toHaveBeenCalledWith(null);
  });

  it("keeps the preview in place after selecting a palette so the commit does not flash", async () => {
    const { onAppearanceThemeChange, onAppearanceThemePreview } =
      renderSection();
    await openPaletteMenu();

    const item = screen.getByRole("menuitemradio", { name: /Nord/u });
    fireEvent.focus(item);
    onAppearanceThemePreview.mockClear();
    fireEvent.click(item);
    fireEvent.blur(item);

    expect(onAppearanceThemeChange).toHaveBeenCalledWith("nord");
    expect(onAppearanceThemePreview).not.toHaveBeenCalledWith(null);
  });

  it("previews again after a selection once the menu reopens", async () => {
    const { onAppearanceThemePreview } = renderSection();
    await openPaletteMenu();
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Nord/u }));

    await openPaletteMenu();
    fireEvent.focus(screen.getByRole("menuitemradio", { name: /Dracula/u }));
    expect(onAppearanceThemePreview).toHaveBeenLastCalledWith("dracula");
    fireEvent.blur(screen.getByRole("menuitemradio", { name: /Dracula/u }));
    expect(onAppearanceThemePreview).toHaveBeenLastCalledWith(null);
  });
});
