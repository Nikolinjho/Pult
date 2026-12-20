import type { AppCommandId } from "@pult/domain";
import {
  APP_COMMAND_GROUPS,
  localizeAppCommand,
} from "@/lib/app-command-metadata";
import type { AppShortcutPresentation } from "@/lib/app-keybindings";
import { english, type Translate } from "@/lib/i18n";
import type { PaletteAction } from "./palette-action";

export const PALETTE_COMMAND_IDS: readonly AppCommandId[] =
  APP_COMMAND_GROUPS.flatMap((group) =>
    group.commands
      .filter((metadata) => metadata.paletteVisible)
      .map((metadata) => metadata.command),
  );

export function paletteActionIdForCommand(command: AppCommandId): string {
  return `app:${command}`;
}

export interface BuildAppCommandActionsArgs {
  target: EventTarget | null;
  translate?: Translate;
  isCommandAvailable: (
    command: AppCommandId,
    target: EventTarget | null,
  ) => boolean;
  dispatch: (command: AppCommandId, target: EventTarget | null) => void;
  shortcuts: ReadonlyMap<AppCommandId, AppShortcutPresentation>;
}

export function buildAppCommandActions(
  args: BuildAppCommandActionsArgs,
): PaletteAction[] {
  const actions: PaletteAction[] = [];
  const t = args.translate ?? english;
  for (const group of APP_COMMAND_GROUPS) {
    for (const metadata of group.commands) {
      if (!metadata.paletteVisible) continue;
      const command = metadata.command;
      if (!args.isCommandAvailable(command, args.target)) continue;
      const { label, keywords } = localizeAppCommand(metadata, t);
      actions.push({
        id: paletteActionIdForCommand(command),
        bucket: group.label === "Threads" ? "Threads" : "Actions",
        group: group.label,
        title: label,
        keywords,
        shortcut: args.shortcuts.get(command) ?? null,
        run: () => args.dispatch(command, args.target),
      });
    }
  }
  return actions;
}
