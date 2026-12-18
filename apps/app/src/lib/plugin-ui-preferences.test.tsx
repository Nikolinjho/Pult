// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { createStore, Provider as JotaiProvider } from "jotai";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UiPreferenceKey } from "@pult/domain";

const mocks = vi.hoisted(() => ({
  preferences: vi.fn(),
}));

vi.mock("@/hooks/queries/system-queries", () => ({
  uiPreferencesQueryOptions: () => ({ queryKey: ["ui-preferences"] }),
  useUiPreferences: mocks.preferences,
}));

const { usePluginUiPreference } = await import("./plugin-ui-preferences");
const { sidebarAttentionSectionsAtom } =
  await import("@/components/settings/SidebarAttentionSectionsSetting");

function wrapper(store: ReturnType<typeof createStore>) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <JotaiProvider store={store}>{children}</JotaiProvider>;
  };
}

afterEach(() => {
  cleanup();
  mocks.preferences.mockReset();
});

describe("usePluginUiPreference", () => {
  it("читает значение из общего атома, который пишет Settings", () => {
    mocks.preferences.mockReturnValue({ data: undefined });
    const store = createStore();
    const { result } = renderHook(
      () => usePluginUiPreference("sidebar.attentionSections"),
      { wrapper: wrapper(store) },
    );
    expect(result.current).toBe(true);
    act(() => store.set(sidebarAttentionSectionsAtom, false));
    expect(result.current).toBe(false);
  });

  it("берёт значение незарегистрированного ключа из синхронизированного запроса", () => {
    mocks.preferences.mockReturnValue({
      data: {
        preferences: {
          "sidebar.updates.providerCli": { revision: 3, value: false },
        },
      },
    });
    const { result } = renderHook(
      () => usePluginUiPreference("sidebar.updates.providerCli"),
      { wrapper: wrapper(createStore()) },
    );
    expect(result.current).toBe(false);
  });

  it("отдаёт значение по умолчанию, пока настройки не загрузились", () => {
    mocks.preferences.mockReturnValue({ data: undefined });
    const { result } = renderHook(
      () => usePluginUiPreference("threadContextCard.pinned"),
      { wrapper: wrapper(createStore()) },
    );
    expect(result.current).toBe(true);
  });

  it("возвращает undefined для ключа, которого этот Pult не знает", () => {
    mocks.preferences.mockReturnValue({ data: undefined });
    const { result } = renderHook(
      () =>
        usePluginUiPreference(
          "sidebar.unknownKey" as unknown as UiPreferenceKey,
        ),
      { wrapper: wrapper(createStore()) },
    );
    expect(result.current).toBeUndefined();
  });
});
