import { DiffLanguageContext } from "@pult/shared-ui/git-diff/files-view";
import { useState } from "react";
import {
  MergeRequestDiffToolbar,
  type GitDiffSelectionOption,
} from "./GitDiffToolbar.js";

export default {
  title: "plugins/Git/Diff selector",
};

const HOUR_MS = 3_600_000;
const NOON = new Date().setHours(12, 0, 0, 0);

function commit(
  sha: string,
  label: string,
  hoursBeforeNoon: number,
): GitDiffSelectionOption {
  return {
    value: sha,
    label,
    monoPrefix: sha,
    authoredAt: NOON - hoursBeforeNoon * HOUR_MS,
  };
}

const COMMITS = [
  commit("a41c9e2", "fix(search): keep the query when the panel closes", 0),
  commit("7f03b18", "feat(search): highlight matches in file names", 1.2),
  commit("c90d5aa", "test(search): cover empty results", 2.7),
  commit("2be6714", "refactor(search): move ranking to its own module", 14.2),
  commit("e18f4c3", "feat(search): rank recent files first", 14.5),
  commit("50a7d9b", "feat(search): add keyboard navigation", 18),
  commit("93bc02f", "feat(search): show results in a panel", 120),
  commit("1d6e8f7", "chore(search): add the search module", 121.4),
  ...Array.from({ length: 12 }, (_, index) =>
    commit(
      `b0${index + 10}c4d`,
      `docs(search): revise note ${index + 1}`,
      9_600 + index,
    ),
  ),
];

const MERGE_REQUEST: GitDiffSelectionOption = {
  value: "merge_request",
  label: "Merge request: feat(search): add file search",
  monoPrefix: "!12",
};

function Stage({
  language,
  width,
  initial,
  commits = COMMITS,
}: {
  language: "en" | "ru";
  width: number;
  initial: string;
  commits?: readonly GitDiffSelectionOption[];
}) {
  const ru = language === "ru";
  const [value, setValue] = useState(initial);
  return (
    <DiffLanguageContext.Provider value={language}>
      <div
        className="max-w-full rounded-md border border-border bg-background"
        style={{ width }}
      >
        <MergeRequestDiffToolbar
          mergeRequestLink={null}
          selectionValue={value}
          selectionOptions={[
            { value: "all", label: ru ? "Все изменения" : "All changes" },
            ...commits,
            MERGE_REQUEST,
          ]}
          onSelectionChange={setValue}
        />
      </div>
    </DiffLanguageContext.Provider>
  );
}

export function CommitsByDay() {
  return (
    <div className="p-6">
      <Stage language="en" width={560} initial="merge_request" />
    </div>
  );
}

export function CommitsByDayRussian() {
  return (
    <div className="p-6">
      <Stage language="ru" width={560} initial="2be6714" />
    </div>
  );
}

export function NarrowPanel() {
  return (
    <div className="p-6">
      <Stage language="ru" width={300} initial="2be6714" />
    </div>
  );
}

export function WithoutCommits() {
  return (
    <div className="p-6">
      <Stage language="en" width={560} initial="merge_request" commits={[]} />
    </div>
  );
}
