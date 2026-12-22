import type { InterfaceLanguage, PromptInput } from "@pult/domain";
import {
  countQueuedMessageAttachments,
  formatQueuedMessagePreview,
} from "@pult/client-core";
import { pluralLabel } from "@/lib/i18n";

const SINGLE_ATTACHMENT_PATTERN = /^Attachment only \((?<name>.*)\)$/su;

function hasVisibleText(input: readonly PromptInput[]): boolean {
  return input.some(
    (chunk) =>
      chunk.type === "text" &&
      chunk.visibility !== "agent-only" &&
      chunk.text.trim().length > 0,
  );
}

export function queuedMessagePreview(
  input: readonly PromptInput[],
  language: InterfaceLanguage,
  options: { truncate?: boolean } = {},
): string {
  const preview = formatQueuedMessagePreview(input, options);
  if (language !== "ru" || hasVisibleText(input)) return preview;
  const attachmentCount = countQueuedMessageAttachments(input);
  if (attachmentCount === 0) return "(пустое сообщение)";
  const name =
    attachmentCount === 1
      ? SINGLE_ATTACHMENT_PATTERN.exec(preview)?.groups?.name
      : undefined;
  return `Только вложения (${
    name ??
    pluralLabel(language, attachmentCount, {
      en: ["{count} file", "{count} files"],
      ru: ["{count} файл", "{count} файла", "{count} файлов"],
    })
  })`;
}
