import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CHROME_SECTION_LABEL_CLASS } from "@pult/shared-ui/chrome-style-tokens";
import { CONTEXT_INACTIVE_TEXT_CLASS } from "@pult/shared-ui/context-selection";
import {
  SIDEBAR_SUCCESS_STATUS_DOT_CLASS,
  SIDEBAR_WORKING_STATUS_COLOR_CLASS,
} from "@pult/shared-ui/sidebar-row-classes";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../../..");

const ERROR_TEXT_FILES = [
  "apps/web/src/components/connect-ui.tsx",
  "apps/app/src/lib/define-split.tsx",
  "apps/app/src/views/thread-detail/ThreadScreen.tsx",
  "apps/app/src/components/thread/timeline/ThreadTimelineSurface.tsx",
  "apps/app/src/components/thread/timeline/ThreadTimelineRows.tsx",
  "apps/app/src/components/thread/timeline/ThreadContextWindowIndicator.tsx",
  "apps/app/src/components/dialogs/RenameDialogContent.tsx",
  "apps/app/src/components/dialogs/ThreadSnoozeDialog.tsx",
  "apps/app/src/components/dialogs/ProjectPathDialog.tsx",
  "apps/app/src/components/dialogs/RemotePathBrowser.tsx",
  "apps/app/src/components/secondary-panel/BrowserFindBar.tsx",
  "apps/app/src/components/secondary-panel/info/ThreadStorageSection.tsx",
  "apps/app/src/components/plugin/PluginSettings.tsx",
  "apps/app/src/components/promptbox/MicrophonePreferencesPopoverContent.tsx",
  "apps/app/src/components/ui/event-code-block.tsx",
  "apps/app/src/components/ui/split-button.tsx",
  "packages/shared-ui/src/components/ui/form.tsx",
  "packages/shared-ui/src/components/ui/action-menu-items.tsx",
  "packages/shared-ui/src/components/ui/inline-rename-editor.tsx",
  "packages/shared-ui/src/components/ui/schedule-time-fields.tsx",
  "packages/shared-ui/src/components/ui/rename-session-dialog.tsx",
  "packages/shared-ui/src/components/git-diff/files-view/DiffFileCard.tsx",
  "packages/shared-ui/src/components/git-diff/GitDiffCardBody.tsx",
  "plugins/git/ui/diff/GitDiffTabContent.tsx",
  "plugins/composer/src/mentions/MentionMenu.tsx",
  "plugins/composer/src/PromptBoxInternal.tsx",
  "plugins/concurrency-limit/app.tsx",
  "plugins/mr-dashboard/ui/settings/settings-rows.tsx",
  "plugins/mr-dashboard/ui/settings/SourcesSection.tsx",
  "plugins/thread-list/app/list/ThreadSectionCreateDialog.tsx",
  "plugins/keep-awake/app.tsx",
  "plugins/theme-preview/app.tsx",
  "plugins/inline-vis/app.tsx",
  "plugins/provider-acp/app.tsx",
  "plugins/provider-usage/LimitNotificationCard.tsx",
  "plugins/tasks/components/staged-attachments.tsx",
  "plugins/tasks/views/manage/new-task-dialog.tsx",
  "plugins/tasks/views/manage/new-project-dialog.tsx",
  "plugins/tasks/views/manage/preset-dialog.tsx",
  "plugins/tasks/views/detail/index.tsx",
  "plugins/tasks/views/detail/meta.tsx",
  "plugins/tasks/views/label-picker.tsx",
  "plugins/tasks/views/activity/task-activity.tsx",
  "plugins/tasks/views/board/index.tsx",
  "plugins/tasks/views/embed/index.tsx",
];

const MUTED_TEXT_FILES = [
  "packages/shared-ui/src/components/ui/thread-list-empty-state.tsx",
  "apps/app/src/components/ui/markdown-preview.tsx",
  "plugins/mr-dashboard/ui/settings/settings-rows.tsx",
  "plugins/plugin-api-docs/src/product-map.tsx",
  "plugins/plugin-api-docs/src/wireframes.tsx",
  "plugins/thread-list/app/ui/sidebar.tsx",
  "plugins/tasks/views/activity/task-activity.tsx",
  "plugins/navigation/app/TopList.tsx",
];

const DIMMED_TEXT_FILES = [
  "plugins/thread-list/app/rows/ThreadRow.tsx",
  "plugins/git/ui/workspace-changes-list.tsx",
  "plugins/git/ui/diff/RepositoryPicker.tsx",
  "plugins/mr-dashboard/ui/row/MergeRequestInfoRow.tsx",
  "plugins/mr-dashboard/ui/row/MergeRequestContextSegment.tsx",
  "apps/app/src/components/thread/timeline/ToolCallDetailBlock.tsx",
  "apps/app/src/components/thread/timeline/TerminalOutputBlock.tsx",
  "apps/app/src/components/thread/timeline/GeneratedConversationMessage.tsx",
  "apps/app/src/components/pickers/model-load-error-message.tsx",
  "apps/app/src/components/secondary-panel/launcherRow.tsx",
  "packages/shared-ui/src/components/ui/activity-row-styles.ts",
  "packages/shared-ui/src/components/ui/resource/row.tsx",
  "plugins/account-pool/app.tsx",
];

function matches(files: string[], pattern: RegExp): string[] {
  return files.flatMap((file) =>
    [...readFileSync(join(root, file), "utf8").matchAll(pattern)].map(
      (match) => `${file}: ${match[0]}`,
    ),
  );
}

describe("цветовой контракт интерфейса", () => {
  it("рисует текст ошибок токеном text-destructive-text", () => {
    expect(
      matches(ERROR_TEXT_FILES, /(?<![\w-])text-destructive(?![-\w])/g),
    ).toEqual([]);
  });

  it("не делает приглушённый текст прозрачным", () => {
    expect(
      matches(
        MUTED_TEXT_FILES,
        /(?<![\w:-])text-(?:subtle-|muted-|sidebar-)foreground\/\d+/g,
      ),
    ).toEqual([]);
  });

  it("не приглушает строки через opacity", () => {
    expect(
      matches(
        DIMMED_TEXT_FILES,
        /(?:isArchived|dimmed|isDimmed|isLive|enabled|muted)\b[^\n]{0,80}opacity-\d+|muted: "[^"]*opacity-\d+|(?:text-\S*foreground|leading-tight|mt-1) opacity-(?:70|80)\b/g,
      ),
    ).toEqual([]);
  });

  it("использует непрозрачные токены для подписей и значков статуса", () => {
    expect(CHROME_SECTION_LABEL_CLASS).toContain("text-subtle-foreground");
    expect(CHROME_SECTION_LABEL_CLASS).not.toContain("foreground/");
    expect(CONTEXT_INACTIVE_TEXT_CLASS).toBe("text-subtle-foreground");
    expect(SIDEBAR_WORKING_STATUS_COLOR_CLASS).toBe("text-muted-foreground/75");
  });

  it("рисует точку непрочитанного синим, а не цветом ошибки", () => {
    expect(SIDEBAR_SUCCESS_STATUS_DOT_CLASS).toContain("bg-timeline-accent");
    expect(SIDEBAR_SUCCESS_STATUS_DOT_CLASS).not.toContain("destructive");
  });
});
