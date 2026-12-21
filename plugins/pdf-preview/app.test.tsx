// @vitest-environment jsdom
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";

const app = await loadPluginApp(() => import("./app"));

const source = {
  kind: "thread-storage" as const,
  threadId: "thr_1",
  environmentId: "env_1",
  projectId: null,
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: vi.fn(() => "blob:pdf-preview"),
    revokeObjectURL: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PDF file opener", () => {
  it("loads a storage PDF once into a revoked object URL and leaves the viewer unsandboxed", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(new Uint8Array([37, 80, 68, 70]), {
        headers: { "content-type": "application/pdf" },
      }),
    );
    const slot = renderSlot(app.fileOpeners[0]!, {
      path: "reports/quarter one.pdf",
      source,
      Original: () => <div>Built-in preview</div>,
    });

    const frame = await waitFor(() => {
      const element = slot.container.querySelector("iframe");
      expect(element).toBeTruthy();
      return element as HTMLIFrameElement;
    });

    expect(fetch).toHaveBeenCalledWith(
      "/api/v1/threads/thr_1/thread-storage/files/reports/quarter%20one.pdf",
      expect.objectContaining({ credentials: "same-origin" }),
    );
    expect(frame.getAttribute("src")).toBe("blob:pdf-preview");
    expect(frame.getAttribute("title")).toBe("reports/quarter one.pdf");
    expect(frame.hasAttribute("sandbox")).toBe(false);
    expect(URL.createObjectURL).toHaveBeenCalledOnce();

    fireEvent.load(frame);
    await waitFor(() =>
      expect(
        slot.queryByLabelText("Rendering reports/quarter one.pdf"),
      ).toBeNull(),
    );
    slot.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:pdf-preview");
  });

  it("rejects a non-PDF response before creating an unsandboxed frame", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response("<script>parent.pwned = true</script>", {
        headers: { "content-type": "text/html" },
      }),
    );
    const slot = renderSlot(app.fileOpeners[0]!, {
      path: "spoofed.pdf",
      source,
      Original: () => null,
    });

    expect((await slot.findByRole("alert")).textContent).toMatch(
      /response was not a PDF/i,
    );
    expect(slot.container.querySelector("iframe")).toBeNull();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
});

it("при смене хоста повторно загружает тот же путь и позволяет повторить запрос после ошибки", async () => {
  vi.mocked(fetch)
    .mockResolvedValueOnce(
      new Response("", { headers: { "content-type": "application/pdf" } }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(
      new Response("", { headers: { "content-type": "application/pdf" } }),
    );
  const registration = app.fileOpeners[0]!;
  const props = {
    path: "plan.pdf",
    source: {
      kind: "workspace" as const,
      environmentId: null,
      projectId: "bay",
      threadId: null,
      experimental_hostId: "north",
    },
    Original: () => null,
  };
  const slot = renderSlot(registration, props, {
    uiPreferences: { "appearance.language": "ru" },
  });
  await slot.findByTitle("plan.pdf");
  const Component = registration.component;
  slot.lifecycle.rerender(
    <Component
      {...props}
      source={{ ...props.source, experimental_hostId: "south" }}
    />,
  );
  expect((await slot.findByRole("alert")).textContent).toContain(
    "Сервер вернул код 503",
  );
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:pdf-preview");
  fireEvent.click(slot.getByRole("button", { name: "Повторить" }));
  await slot.findByTitle("plan.pdf");
  expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual([
    "/api/v1/projects/bay/hosts/north/files/plan.pdf",
    "/api/v1/projects/bay/hosts/south/files/plan.pdf",
    "/api/v1/projects/bay/hosts/south/files/plan.pdf",
  ]);
});
