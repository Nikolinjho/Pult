// @vitest-environment jsdom
import { cleanup } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, it, vi } from "vitest";
import {
  renderSlot,
  type PluginRpcTestHandlers,
} from "@pult/plugin-sdk/testing/app";
import { DEFAULT_DIFF_FILE_FILTERS } from "@pult/shared-ui/git-diff/file-filters";
import {
  createDiffFilesContractPreferences,
  diffFilesContractCases,
  type DiffFilesContractFile,
  type DiffFilesContractRenderOptions,
} from "@pult/shared-ui/git-diff/files-view-contract";
import type {
  GitPatchResult,
  GitViewedFile,
  WorkspaceDiffTarget,
} from "../../contract.js";
import { gitRpcContract } from "../../rpc-contract.js";
import { DiffFilesPanel } from "./DiffFilesPanel.js";
import { makeDiffFileEntry } from "./diff-file-fixtures.js";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    range: { startIndex: 0, endIndex: count - 1 },
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 40,
      })),
    getTotalSize: () => count * 40,
    measureElement: () => {},
    scrollToIndex: () => {},
  }),
}));

const TARGET: WorkspaceDiffTarget = { type: "uncommitted" };

function revisionOf(path: string): string {
  return `rev:${path}`;
}

function gitSurface() {
  const changes: { path: string; viewed: boolean }[] = [];
  let preferences: ReturnType<
    typeof createDiffFilesContractPreferences
  > | null = null;
  return {
    viewedChanges: () => changes,
    navigatorSizeWrites: () => preferences?.writes ?? [],
    render(
      files: readonly DiffFilesContractFile[],
      options?: DiffFilesContractRenderOptions,
    ) {
      preferences = createDiffFilesContractPreferences(options);
      let viewed: GitViewedFile[] = files
        .filter((file) => file.viewed)
        .map((file) => ({ path: file.path, revision: revisionOf(file.path) }));
      const entries = files.map((file) =>
        makeDiffFileEntry({
          path: file.path,
          revision: revisionOf(file.path),
          additions: 1,
          deletions: 1,
        }),
      );
      const rpc: Partial<PluginRpcTestHandlers<typeof gitRpcContract>> = {
        viewed: () => ({ files: viewed }),
        markViewed: (input: { path: string; revision: string }) => {
          changes.push({ path: input.path, viewed: true });
          viewed = [
            ...viewed.filter((file) => file.path !== input.path),
            { path: input.path, revision: input.revision },
          ];
          return { ok: true as const };
        },
        clearViewed: (input: { path?: string }) => {
          changes.push({ path: input.path ?? "", viewed: false });
          viewed = viewed.filter((file) => file.path !== input.path);
          return { ok: true as const };
        },
        patches: ({ keys }: { keys: readonly string[] }) =>
          Object.fromEntries(
            keys.map((key) => {
              const path = JSON.parse(key)[3] as string;
              const result: GitPatchResult = {
                outcome: "available",
                patch: {
                  path,
                  patch: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-old\n+new\n`,
                  truncated: false,
                },
              };
              return [key, result];
            }),
          ),
      };
      function Panel() {
        const [fileFilter, setFileFilter] = useState("");
        return (
          <DiffFilesPanel
            environmentId="env-contract"
            target={TARGET}
            diffIdentity="env-contract:uncommitted"
            files={entries}
            filters={DEFAULT_DIFF_FILE_FILTERS}
            fileFilter={fileFilter}
            onFileFilterChange={setFileFilter}
            initialPatches={[]}
            presentation={{
              view: "unified",
              overflow: "scroll",
              showLineNumbers: true,
            }}
            ignoreWhitespace={false}
            isLive
            isPlaceholder={false}
          />
        );
      }
      renderSlot(
        { component: Panel },
        {},
        {
          rpc: rpc as PluginRpcTestHandlers<typeof gitRpcContract>,
          experimental_rpcContract: gitRpcContract,
          pluginId: "pult--git",
          ...preferences.slotOptions,
        },
      );
    },
  };
}

afterEach(() => {
  cleanup();
});

describe("контракт общего вида диффа: вкладка Diff треда", () => {
  for (const contractCase of diffFilesContractCases) {
    it(contractCase.name, () => contractCase.run(gitSurface()));
  }
});
