// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { pluginListQueryKey } from "@/hooks/queries/query-keys";
import { makeInstalledPlugin } from "@/test/fixtures/plugins";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import { MobileAppSection } from "./MobileAppSection";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(plugins: ReturnType<typeof makeInstalledPlugin>[]) {
  const { queryClient, wrapper } = createQueryClientTestHarness();
  queryClient.setQueryData(pluginListQueryKey(true), plugins);
  render(
    <MemoryRouter>
      <MobileAppSection />
    </MemoryRouter>,
    { wrapper },
  );
}

it("открывает управление установленным отключённым плагином", () => {
  vi.stubGlobal("fetch", async () => Response.json({ jobs: [] }));
  show([
    makeInstalledPlugin({
      id: "pult--tailscale",
      enabled: false,
      status: "disabled",
    }),
  ]);
  expect(
    screen.getByRole("link", { name: "Manage Tailscale" }).getAttribute("href"),
  ).toBe("/settings/plugins/pult--tailscale?view=installed");
});

it("устанавливает отсутствующий плагин из встроенного каталога и показывает ход установки", async () => {
  let request: unknown;
  const target = { entryId: "tailscale", marketplace: "pult-official" };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "/api/v1/plugin-catalog/install") {
      request = JSON.parse(String(init?.body));
      return Response.json(
        {
          ok: true,
          job: {
            id: "job-flint",
            displayName: "Tailscale",
            state: "queued",
            target: { kind: "catalog", ...target },
          },
        },
        { status: 202 },
      );
    }
    return Response.json({ jobs: [] });
  });
  show([]);
  fireEvent.click(
    screen.getByRole("button", { name: "Install Tailscale plugin" }),
  );
  await vi.waitFor(() => expect(request).toEqual(target));
  expect(
    (
      await screen.findByRole("button", { name: "Installing Tailscale…" })
    ).hasAttribute("disabled"),
  ).toBe(true);
});
