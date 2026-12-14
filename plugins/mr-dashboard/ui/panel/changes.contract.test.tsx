// @vitest-environment jsdom
import { cleanup } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, it, vi } from "vitest";
import { renderSlot } from "@pult/plugin-sdk/testing/app";
import {
  createDiffFilesContractPreferences,
  diffFilesContractCases,
  type DiffFilesContractFile,
  type DiffFilesContractRenderOptions,
} from "@pult/shared-ui/git-diff/files-view-contract";
import type { ChangedFile, MergeRequestChanges } from "../../contract";
import { ChangesList } from "./ReviewView";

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

function changedFile(file: DiffFilesContractFile): ChangedFile {
  return {
    path: file.path,
    oldPath: file.path,
    status: "modified",
    additions: 1,
    deletions: 1,
    patch: "@@ -1 +1 @@\n-old\n+new\n",
    tooLarge: false,
    fingerprint: `fp:${file.path}`,
    viewed: file.viewed,
    changedSinceViewed: false,
  };
}

function mergeRequestSurface() {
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
      const initial: MergeRequestChanges = {
        headSha: "c0ffee",
        complete: true,
        progress: {
          viewed: files.filter((file) => file.viewed).length,
          total: files.length,
        },
        files: files.map(changedFile),
      };
      function Changes() {
        const [data, setData] = useState(initial);
        return (
          <ChangesList
            mergeRequestKey="group/app!7"
            changes={data}
            pending={false}
            onMark={(paths, viewed) => {
              for (const path of paths) changes.push({ path, viewed });
              setData((current) => ({
                ...current,
                files: current.files.map((file) =>
                  paths.includes(file.path) ? { ...file, viewed } : file,
                ),
              }));
            }}
          />
        );
      }
      renderSlot({ component: Changes }, {}, preferences.slotOptions);
    },
  };
}

afterEach(() => {
  cleanup();
});

describe("контракт общего вида диффа: Changes в MR dashboard", () => {
  for (const contractCase of diffFilesContractCases) {
    it(contractCase.name, () => contractCase.run(mergeRequestSurface()));
  }
});
