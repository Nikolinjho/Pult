// @vitest-environment jsdom

import type { ReactNode } from "react";
import type { Environment } from "@pult/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { sdk } from "@/lib/sdk";
import { usePersonalWorkspaceFiles } from "./environment-queries";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type WorkspaceEnvironment = Pick<
  Environment,
  "hostId" | "id" | "path" | "status" | "workspaceProvisionType"
>;

const PERSONAL: WorkspaceEnvironment = {
  hostId: "host_a",
  id: "env_a",
  path: "/box",
  status: "ready",
  workspaceProvisionType: "personal",
};

function renderFiles(environment: WorkspaceEnvironment) {
  const client = new QueryClient();
  return renderHook(
    () => usePersonalWorkspaceFiles(environment, { enabled: true }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
}

it("загружает файлы личного workspace без скрытых файлов", async () => {
  const list = vi.spyOn(sdk.files, "list").mockResolvedValue({
    files: [{ path: "report.html", name: "report.html" }],
    truncated: false,
  });

  const { result } = renderFiles(PERSONAL);

  await waitFor(() => expect(result.current.data?.files).toHaveLength(1));
  expect(list).toHaveBeenCalledWith(
    expect.objectContaining({
      hostId: "host_a",
      path: "/box",
      includeHidden: false,
    }),
  );
});

it.each<Partial<WorkspaceEnvironment>>([
  { workspaceProvisionType: "managed-worktree" },
  { workspaceProvisionType: "unmanaged" },
  { status: "provisioning" },
])("не запрашивает файлы для %o", (override) => {
  const list = vi.spyOn(sdk.files, "list");
  renderFiles({ ...PERSONAL, ...override });
  expect(list).not.toHaveBeenCalled();
});
