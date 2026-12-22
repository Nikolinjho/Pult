import { describePendingInteractionToolUse } from "@pult/core-ui";
import {
  isApprovalPendingInteraction,
  type ApprovalPendingInteractionPayload,
  type InterfaceLanguage,
  type PendingInteraction,
  type PendingInteractionCommandAction,
  type PendingInteractionGrantablePermissionProfile,
  type ThreadEventFileChange,
} from "@pult/domain";
import { extractShellCommandFromString } from "@pult/thread-view";
import { pluralLabel } from "@/lib/i18n";
import type { InteractionRequestView } from "./interaction-request";

export type ApprovalRequestSubject = Extract<
  InteractionRequestView,
  { family: "approval" }
>["subject"];

type FileChangeSubject = Extract<
  ApprovalRequestSubject,
  { kind: "file_change" }
>;
type CommandSubject = Extract<ApprovalRequestSubject, { kind: "command" }>;

export interface RequestHeaderSubject {
  format: "code" | "path" | "text";
  text: string;
  more: string | null;
  fullText: string;
}

export interface ApprovalRequestHeader {
  label: string;
  subject: RequestHeaderSubject | null;
}

export interface ApprovalDetailGroup {
  id: string;
  label: string;
  items: readonly string[];
  isMonospace: boolean;
}

const NO_FILE_CHANGES: readonly ThreadEventFileChange[] = [];

export function requestedFileChanges(
  interaction: PendingInteraction,
): readonly ThreadEventFileChange[] {
  return isApprovalPendingInteraction(interaction)
    ? (interaction.fileChanges ?? NO_FILE_CHANGES)
    : NO_FILE_CHANGES;
}

function unwrapBacktickedCommand(command: string): string {
  const trimmed = command.trim();
  return trimmed.length > 2 &&
    trimmed.startsWith("`") &&
    trimmed.endsWith("`") &&
    !trimmed.slice(1, -1).includes("`")
    ? trimmed.slice(1, -1)
    : command;
}

export function requestedCommand(subject: CommandSubject): string {
  return unwrapBacktickedCommand(
    extractShellCommandFromString(subject.command) ?? subject.command,
  );
}

export function textHeaderSubject(text: string): RequestHeaderSubject {
  return { format: "text", text, more: null, fullText: text };
}

export function pathHeaderSubject(
  paths: readonly string[],
  language: InterfaceLanguage,
): RequestHeaderSubject | null {
  const [first] = paths;
  if (first === undefined) return null;
  return {
    format: "path",
    text: first,
    more:
      paths.length === 1
        ? null
        : pluralLabel(language, paths.length - 1, {
            en: ["{count} more", "{count} more"],
            ru: ["ещё {count}", "ещё {count}", "ещё {count}"],
          }),
    fullText: paths.join("\n"),
  };
}

function codeHeaderSubject(code: string): RequestHeaderSubject {
  return { format: "code", text: code, more: null, fullText: code };
}

export function describeApprovalRequestHeader({
  fileChanges,
  language,
  payload,
  subject,
}: {
  fileChanges: readonly ThreadEventFileChange[];
  language: InterfaceLanguage;
  payload: ApprovalPendingInteractionPayload;
  subject: ApprovalRequestSubject;
}): ApprovalRequestHeader {
  const ru = language === "ru";
  switch (subject.kind) {
    case "command":
      return {
        label: ru ? "Команда" : "Command",
        subject: codeHeaderSubject(requestedCommand(subject)),
      };
    case "file_change":
      return {
        label:
          fileChanges.length === 1
            ? ru
              ? "Изменение файла"
              : "File change"
            : ru
              ? "Изменение файлов"
              : "File changes",
        subject: pathHeaderSubject(
          fileChanges.length > 0
            ? fileChanges.map((change) => change.movePath ?? change.path)
            : writeScopePaths(subject),
          language,
        ),
      };
    case "permission_grant": {
      const { fileSystem, network } = subject.permissions;
      return {
        label: ru ? "Запрос прав" : "Permission request",
        subject:
          pathHeaderSubject(
            [...(fileSystem?.write ?? []), ...(fileSystem?.read ?? [])],
            language,
          ) ??
          (network?.enabled === true
            ? textHeaderSubject(ru ? "Доступ к сети" : "Network access")
            : subject.toolName === null
              ? null
              : codeHeaderSubject(subject.toolName)),
      };
    }
    case "tool_use": {
      const ask = describePendingInteractionToolUse({ ...payload, subject });
      return {
        label: ru ? "Инструмент" : "Tool",
        subject: codeHeaderSubject(ask.headline ?? ask.tool),
      };
    }
  }
}

function writeScopePaths(subject: FileChangeSubject): readonly string[] {
  return subject.writeScope === null ? [] : [subject.writeScope];
}

export function describePermissionGroups(
  permissions: PendingInteractionGrantablePermissionProfile | null,
  language: InterfaceLanguage,
  duration: "request" | "session",
): ApprovalDetailGroup[] {
  if (permissions === null) return [];
  const ru = language === "ru";
  const isSession = duration === "session";
  const groups: ApprovalDetailGroup[] = [
    {
      id: `${duration}-write`,
      label: isSession
        ? ru
          ? "Запись на всю сессию"
          : "Write for the session"
        : ru
          ? "Запись"
          : "Write",
      items: permissions.fileSystem?.write ?? [],
      isMonospace: true,
    },
    {
      id: `${duration}-read`,
      label: isSession
        ? ru
          ? "Чтение на всю сессию"
          : "Read for the session"
        : ru
          ? "Чтение"
          : "Read",
      items: permissions.fileSystem?.read ?? [],
      isMonospace: true,
    },
    {
      id: `${duration}-network`,
      label: isSession
        ? ru
          ? "Сеть на всю сессию"
          : "Network for the session"
        : ru
          ? "Сеть"
          : "Network",
      items:
        permissions.network?.enabled === true
          ? [ru ? "Доступ к сети" : "Network access"]
          : [],
      isMonospace: false,
    },
  ];
  return groups.filter((group) => group.items.length > 0);
}

export function describeFileChangeGroups(
  subject: FileChangeSubject,
  fileChanges: readonly ThreadEventFileChange[],
  language: InterfaceLanguage,
): ApprovalDetailGroup[] {
  const writeScope = fileChanges.length > 0 ? null : subject.writeScope;
  const scopeGroups = describePermissionGroups(
    writeScope === null
      ? null
      : { network: null, fileSystem: { read: [], write: [writeScope] } },
    language,
    "request",
  );
  const { sessionGrant } = subject;
  const repeatsScope =
    writeScope !== null &&
    sessionGrant?.network?.enabled !== true &&
    sessionGrant?.fileSystem?.read.length === 0 &&
    sessionGrant.fileSystem.write.every((path) => path === writeScope);
  return repeatsScope
    ? scopeGroups
    : [
        ...scopeGroups,
        ...describePermissionGroups(sessionGrant, language, "session"),
      ];
}

function describeCommandAction(
  action: PendingInteractionCommandAction,
  language: InterfaceLanguage,
): string {
  const ru = language === "ru";
  switch (action.type) {
    case "read":
      return `${ru ? "Прочитать" : "Read"} ${action.path}`;
    case "listFiles":
      return [ru ? "Показать список файлов" : "List files", action.path]
        .filter((part) => part !== null)
        .join(ru ? " в " : " in ");
    case "search":
      return [
        action.query === null
          ? ru
            ? "Искать"
            : "Search"
          : ru
            ? `Найти «${action.query}»`
            : `Search for “${action.query}”`,
        action.path,
      ]
        .filter((part) => part !== null)
        .join(ru ? " в " : " in ");
    case "unknown":
      return action.command;
  }
}

export function describeCommandGroups(
  subject: CommandSubject,
  language: InterfaceLanguage,
): ApprovalDetailGroup[] {
  const command = requestedCommand(subject);
  const actions = subject.actions.filter(
    (action) =>
      action.type !== "unknown" ||
      (action.command !== subject.command && action.command !== command),
  );
  return [
    ...(actions.length === 0
      ? []
      : [
          {
            id: "actions",
            label:
              language === "ru"
                ? "Что делает команда"
                : "What the command does",
            items: actions.map((action) =>
              describeCommandAction(action, language),
            ),
            isMonospace: false,
          },
        ]),
    ...describePermissionGroups(subject.sessionGrant, language, "session"),
  ];
}
