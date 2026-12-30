import { RestoreFilesRow, type RestoreFilesRowState } from "./RestoreFilesRow";
import { StoryCard, StoryRow } from "../../../../../.ladle/story-card";

export default {
  title: "thread/timeline/rows/Restore Files",
};

const noop = () => {};

const STATES: readonly {
  disabled?: boolean;
  label: string;
  state: RestoreFilesRowState;
}[] = [
  { label: "available", state: { kind: "available", changedFiles: 5 } },
  {
    label: "thread running",
    disabled: true,
    state: { kind: "available", changedFiles: 5 },
  },
  { label: "restoring", state: { kind: "running", mode: "apply" } },
  {
    label: "restored",
    state: { kind: "restored", canUndo: true, restoredFiles: 5, skipped: [] },
  },
  {
    label: "restored, later turn",
    state: { kind: "restored", canUndo: false, restoredFiles: 5, skipped: [] },
  },
  {
    label: "partly restored",
    state: {
      kind: "restored",
      canUndo: true,
      restoredFiles: 3,
      skipped: [
        { path: "docs/garden/watering-schedule.md", reason: "contested" },
        { path: "src/garden/plants.ts", reason: "contested" },
        { path: "assets/orchard.mov", reason: "too_large" },
      ],
    },
  },
  {
    label: "nothing restored",
    state: { kind: "notice", mode: "apply", restoredFiles: 0, skipped: [] },
  },
  {
    label: "undone in part",
    state: {
      kind: "notice",
      mode: "undo",
      restoredFiles: 4,
      skipped: [{ path: "src/garden/plants.ts", reason: "contested" }],
    },
  },
  {
    label: "folder busy",
    state: { kind: "failed", mode: "apply", failure: "folder-busy" },
  },
  {
    label: "background command",
    state: { kind: "failed", mode: "apply", failure: "background-work" },
  },
];

function Rows() {
  return STATES.map(({ disabled = false, label, state }) => (
    <StoryRow key={label} label={label}>
      <RestoreFilesRow
        disabled={disabled}
        onClose={noop}
        onRestore={noop}
        onRetry={noop}
        onStop={noop}
        onUndo={noop}
        state={state}
      />
    </StoryRow>
  ));
}

export function States() {
  return (
    <StoryCard>
      <Rows />
    </StoryCard>
  );
}

export function NarrowColumn() {
  return (
    <div className="max-w-90">
      <StoryCard>
        <Rows />
      </StoryCard>
    </div>
  );
}
