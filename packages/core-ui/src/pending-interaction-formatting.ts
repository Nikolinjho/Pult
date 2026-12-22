import type {
  InterfaceLanguage,
  PendingInteractionApprovalDecision,
  PendingInteractionApprovalSubject,
  PendingInteractionCommandAction,
  PendingInteractionGrantablePermissionProfile,
  PendingInteractionGrantedPermissionProfile,
  PendingInteractionMacOsPermissions,
  PendingInteraction,
  PendingInteractionResolution,
  PendingInteractionRequestedPermissionProfile,
  ThreadEventFileChange,
} from "@pult/domain";
import {
  isApprovalPendingInteraction,
  isApprovalPendingInteractionPayload,
  isUserQuestionPendingInteractionPayload,
} from "@pult/domain";
import { assertNever } from "./assert-never.js";
import {
  describePendingInteractionToolUse,
  formatPendingInteractionToolUseDetailLines,
} from "./pending-interaction-tool-use.js";

type PendingInteractionPermissionSummaryProfile =
  | PendingInteractionGrantablePermissionProfile
  | PendingInteractionRequestedPermissionProfile;

function summarizeRequestedMacOsPermissions(
  permissions: PendingInteractionMacOsPermissions | null,
): string[] {
  if (permissions === null) {
    return [];
  }

  const summaries: string[] = [];
  if (permissions.accessibility) {
    summaries.push("macOS accessibility");
  }
  if (permissions.launchServices) {
    summaries.push("macOS launch services");
  }
  if (permissions.calendar) {
    summaries.push("macOS calendar");
  }
  if (permissions.reminders) {
    summaries.push("macOS reminders");
  }
  if (permissions.preferences !== "none") {
    summaries.push(
      `macOS preferences (${permissions.preferences.replace("_", " ")})`,
    );
  }
  if (permissions.contacts !== "none") {
    summaries.push(
      `macOS contacts (${permissions.contacts.replace("_", " ")})`,
    );
  }
  if (permissions.automations === "all") {
    summaries.push("macOS automation (all apps)");
  } else if (
    permissions.automations !== "none" &&
    permissions.automations.bundleIds.length > 0
  ) {
    summaries.push(
      permissions.automations.bundleIds.length === 1
        ? "macOS automation (1 app)"
        : `macOS automation (${permissions.automations.bundleIds.length} apps)`,
    );
  }

  return summaries;
}

export function summarizePendingInteractionRequestedPermissions(
  permissions: PendingInteractionPermissionSummaryProfile,
): string[] {
  return [
    ...(permissions.fileSystem?.write ?? []).map((path) => `Write ${path}`),
    ...(permissions.fileSystem?.read ?? []).map((path) => `Read ${path}`),
    ...(permissions.network?.enabled === true ? ["Network access"] : []),
    ...summarizeRequestedMacOsPermissions(
      "macos" in permissions ? permissions.macos : null,
    ),
  ];
}

function summarizeCommandActions(
  actions: PendingInteractionCommandAction[],
): string[] {
  return actions.map((action) => {
    switch (action.type) {
      case "read":
        return `Read ${action.path}`;
      case "listFiles":
        return action.path ? `List files in ${action.path}` : "List files";
      case "search":
        return action.query
          ? `Search for ${action.query}${action.path ? ` in ${action.path}` : ""}`
          : action.path
            ? `Search in ${action.path}`
            : "Search files";
      case "unknown":
        return action.command;
      default:
        return assertNever(action);
    }
  });
}

function formatSessionGrantLines(
  permissions: PendingInteractionGrantablePermissionProfile | null,
): string[] {
  return permissions === null
    ? []
    : summarizePendingInteractionRequestedPermissions(permissions).map(
        (summary) => `Session grant: ${summary}`,
      );
}

function formatFileChangeLine(change: ThreadEventFileChange): string {
  if (change.movePath !== undefined) {
    return `Move ${change.path} -> ${change.movePath}`;
  }
  switch (change.kind) {
    case "add":
      return `Write ${change.path}`;
    case "delete":
      return `Delete ${change.path}`;
    case "update":
      return `Edit ${change.path}`;
    default:
      return assertNever(change.kind);
  }
}

export function formatPendingInteractionSubjectDetailLines(
  interaction: PendingInteraction,
): string[] {
  if (isUserQuestionPendingInteractionPayload(interaction.payload)) {
    return interaction.payload.questions.map((question) => question.prompt);
  }
  if (!isApprovalPendingInteractionPayload(interaction.payload)) {
    return [];
  }
  switch (interaction.payload.subject.kind) {
    case "command": {
      const actionLines = summarizeCommandActions(
        interaction.payload.subject.actions,
      ).map((action) => `Action: ${action}`);
      return [
        `Command: ${interaction.payload.subject.command}`,
        ...(interaction.payload.subject.cwd
          ? [`Cwd: ${interaction.payload.subject.cwd}`]
          : []),
        ...actionLines,
        ...formatSessionGrantLines(interaction.payload.subject.sessionGrant),
      ];
    }
    case "file_change": {
      const fileLines = (
        isApprovalPendingInteraction(interaction)
          ? (interaction.fileChanges ?? [])
          : []
      ).map(formatFileChangeLine);
      const { writeScope, sessionGrant } = interaction.payload.subject;
      return [
        ...fileLines,
        ...(fileLines.length === 0 && writeScope !== null
          ? [`Write root: ${writeScope}`]
          : []),
        ...formatSessionGrantLines(sessionGrant),
      ];
    }
    case "permission_grant": {
      const permissions = summarizePendingInteractionRequestedPermissions(
        interaction.payload.subject.permissions,
      );
      return [
        ...(interaction.payload.subject.toolName
          ? [`Tool: ${interaction.payload.subject.toolName}`]
          : []),
        ...permissions.map((permission) => `Permission: ${permission}`),
      ];
    }
    case "plan": {
      return interaction.payload.subject.planFilePath
        ? [`Plan file: ${interaction.payload.subject.planFilePath}`]
        : [];
    }
    case "tool_use":
      return formatPendingInteractionToolUseDetailLines(
        describePendingInteractionToolUse({
          ...interaction.payload,
          subject: interaction.payload.subject,
        }),
      );
    default:
      return assertNever(interaction.payload.subject);
  }
}

function toGrantedPermissions(
  permissions: PendingInteractionPermissionSummaryProfile,
): PendingInteractionGrantedPermissionProfile {
  return {
    network: permissions.network?.enabled === true ? { enabled: true } : null,
    fileSystem: permissions.fileSystem
      ? {
          read: permissions.fileSystem.read,
          write: permissions.fileSystem.write,
        }
      : null,
  };
}

export function formatApprovalDecisionLabel(
  subject: PendingInteractionApprovalSubject,
  decision: PendingInteractionApprovalDecision,
  language: InterfaceLanguage,
): string {
  const ru = language === "ru";
  if (subject.kind === "plan") {
    if (decision === "deny") return ru ? "Доработать план" : "Keep planning";
    return ru ? "Одобрить план" : "Approve plan";
  }
  if (decision === "deny") return ru ? "Отказать" : "Deny";
  if (
    subject.kind === "permission_grant" &&
    subject.allowOnceScope === "turn"
  ) {
    if (decision === "allow_once") {
      return ru ? "Разрешить до конца хода" : "Allow until end of turn";
    }
    return ru ? "На всю сессию" : "Allow for entire session";
  }
  if (decision === "allow_once")
    return ru ? "Разрешить один раз" : "Allow once";
  return ru ? "Разрешить на сессию" : "Allow for session";
}

export function formatPendingInteractionApprovalResolutionOutcome(
  decision: PendingInteractionApprovalDecision,
): string {
  switch (decision) {
    case "allow_once":
      return "approved";
    case "allow_for_session":
      return "approved for this session";
    case "deny":
      return "denied";
    default:
      return assertNever(decision);
  }
}

function resolveGrantedPermissionsForApproval(
  interaction: PendingInteraction,
  decision: PendingInteractionApprovalDecision,
): PendingInteractionGrantedPermissionProfile | null {
  if (!isApprovalPendingInteractionPayload(interaction.payload)) {
    return null;
  }
  if (interaction.payload.subject.kind === "permission_grant") {
    return toGrantedPermissions(interaction.payload.subject.permissions);
  }

  if (decision !== "allow_for_session") {
    return null;
  }

  if (
    interaction.payload.subject.kind === "command" ||
    interaction.payload.subject.kind === "file_change"
  ) {
    return interaction.payload.subject.sessionGrant;
  }

  return null;
}

export function buildPendingInteractionApprovalResolution(
  interaction: PendingInteraction,
  decision: PendingInteractionApprovalDecision,
): PendingInteractionResolution {
  if (decision === "deny") {
    return {
      decision,
    };
  }

  return {
    decision,
    grantedPermissions: resolveGrantedPermissionsForApproval(
      interaction,
      decision,
    ),
  };
}
