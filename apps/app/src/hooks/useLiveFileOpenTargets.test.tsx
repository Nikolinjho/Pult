// @vitest-environment jsdom

import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { makeEnvironment } from "@pult/test-helpers/domain-fixtures";
import type { OpenInTargetContext } from "@pult/host-daemon-contract";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLiveFileOpenTargets } from "./useLiveFileOpenTargets";
import type { LiveFileRoot } from "./useResolvedLiveFileTarget";

const mocks = vi.hoisted(() => ({
  getEnvironment: vi.fn(),
  openPathInFileTarget: vi.fn(),
}));

vi.mock("@/lib/sdk", () => ({
  sdk: {
    environments: { get: mocks.getEnvironment },
    threads: { storageLocation: vi.fn() },
  },
}));

vi.mock("@/hooks/useRealtimeSubscription", () => ({
  useEnvironmentDetailRealtimeSubscription: () => undefined,
  useThreadDetailRealtimeSubscription: () => undefined,
}));

vi.mock("@/hooks/useHostDaemon", () => ({
  useHostDaemon: () => ({
    isLocalDaemonHost: (hostId: string) => hostId === "host_local",
  }),
}));

vi.mock("@/hooks/useLocalOpenTargets", () => ({
  useLocalOpenTargets: (args: {
    enabled: boolean;
    openContext?: OpenInTargetContext;
  }) => ({
    canOpenPreferredFileTarget:
      args.enabled && args.openContext?.kind === "local",
    fileOpenTargets:
      args.enabled && args.openContext?.kind === "local"
        ? [
            { id: "zed", kind: "native-app", label: "Zed" },
            { id: "finder", kind: "file-manager", label: "Finder" },
          ]
        : [{ id: "zed", kind: "native-app", label: "Zed" }],
    openPathInFileTarget: mocks.openPathInFileTarget,
  }),
}));

const ENVIRONMENT = makeEnvironment({
  id: "env_1",
  hostId: "host_local",
  path: "/work/repo",
  status: "ready",
  hostLifecycle: "active",
});

function renderOpenTargets(initialRoot: LiveFileRoot) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(
    ({ root }: { root: LiveFileRoot }) => useLiveFileOpenTargets(root),
    { wrapper, initialProps: { root: initialRoot } },
  );
}

afterEach(() => {
  cleanup();
  mocks.getEnvironment.mockReset();
  mocks.openPathInFileTarget.mockReset();
});

describe("useLiveFileOpenTargets", () => {
  it("re-renders from false to true once a workspace target resolves", async () => {
    mocks.getEnvironment.mockResolvedValue(ENVIRONMENT);
    const { result } = renderOpenTargets({
      kind: "workspace",
      environmentId: "env_1",
    });

    expect(result.current.canOpenExternally).toBe(false);
    await waitFor(() => expect(result.current.canOpenExternally).toBe(true));
    expect(mocks.getEnvironment).toHaveBeenCalledTimes(1);
  });

  it("checks host targets against their own host's open context", () => {
    const { result, rerender } = renderOpenTargets({
      kind: "host",
      hostId: "host_local",
    });
    expect(result.current.canOpenExternally).toBe(true);

    rerender({ root: { kind: "host", hostId: "host_remote" } });
    expect(result.current.canOpenExternally).toBe(false);
  });

  it("shows a workspace file in the file manager by its absolute path", async () => {
    mocks.getEnvironment.mockResolvedValue(ENVIRONMENT);
    const { result } = renderOpenTargets({
      kind: "workspace",
      environmentId: "env_1",
    });

    expect(result.current.fileManager).toBeNull();
    await waitFor(() =>
      expect(result.current.fileManager?.name).toBe("Finder"),
    );
    result.current.fileManager?.showFile("reports/gallery.html");

    expect(mocks.openPathInFileTarget).toHaveBeenCalledExactlyOnceWith({
      lineNumber: null,
      path: "/work/repo/reports/gallery.html",
      rememberTarget: false,
      targetId: "finder",
    });
  });

  it("offers no file manager for a file on another host", () => {
    const { result } = renderOpenTargets({
      kind: "host",
      hostId: "host_remote",
    });

    expect(result.current.fileManager).toBeNull();
  });
});
