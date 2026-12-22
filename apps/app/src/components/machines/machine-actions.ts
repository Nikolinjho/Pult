import type { Host, InterfaceLanguage } from "@pult/domain";
import type { SystemMachineProvider } from "@pult/server-contract";
import { RETRY_ACTION_ICON } from "@pult/domain/update-state";
import type { ResourceOverflowMenuItem } from "@pult/shared-ui/resource-list";
import { SERVER_MACHINE_REMOVE_DISABLED_REASON } from "@/components/machines/MachineRemoveDialog";
import { machineLifecycleAction } from "@/components/machines/MachineLifecycleActions";
import { canReconnectMachine } from "@/components/machines/machine-status";
import { hostCanRetryUpdate } from "@/lib/host-update-status";
import { english, type Translate } from "@/lib/i18n";

export type MachineActionId =
  | "rename"
  | "reconnect"
  | "retry-update"
  | "lifecycle"
  | "remove";

export type MachineAction = Extract<
  ResourceOverflowMenuItem,
  { onSelect: () => void }
> & { id: MachineActionId };

export interface MachineActionsArgs {
  host: Host;
  machineProvider: SystemMachineProvider | null;
  isPrimary: boolean;
  lifecycleActionPending?: boolean;
  retryUpdatePending?: boolean;
  onRename: () => void;
  onReconnect: () => void;
  onRetryUpdate?: () => void;
  onSuspend?: () => void;
  onResume?: () => void;
  onRetryCleanup?: () => void;
  onRemove?: () => void;
  t?: Translate;
}

export function machineActionsLabel(
  name: string,
  language: InterfaceLanguage,
): string {
  return language === "ru" ? `Действия: ${name}` : `${name} actions`;
}

export function machineActions(args: MachineActionsArgs): MachineAction[] {
  const t = args.t ?? english;
  const actions: MachineAction[] = [
    { id: "rename", label: t("Rename"), icon: "Edit", onSelect: args.onRename },
  ];

  if (canReconnectMachine(args.host))
    actions.push({
      id: "reconnect",
      label: t("Reconnect"),
      icon: "RotateCcw",
      onSelect: args.onReconnect,
    });

  const onRetryUpdate = args.onRetryUpdate;
  if (onRetryUpdate !== undefined && hostCanRetryUpdate(args.host))
    actions.push({
      id: "retry-update",
      label: t(
        (args.retryUpdatePending ?? false)
          ? "Retrying update…"
          : "Retry update",
      ),
      icon: RETRY_ACTION_ICON,
      disabled: args.retryUpdatePending ?? false,
      onSelect: onRetryUpdate,
    });

  const lifecycle = machineLifecycleAction(args.host, args.machineProvider);
  const onLifecycle =
    lifecycle === null
      ? undefined
      : lifecycle.kind === "suspend"
        ? args.onSuspend
        : lifecycle.kind === "resume"
          ? args.onResume
          : args.onRetryCleanup;
  if (lifecycle !== null && onLifecycle !== undefined)
    actions.push({
      id: "lifecycle",
      label: t(lifecycle.label),
      icon: lifecycle.icon,
      disabled: args.lifecycleActionPending ?? false,
      onSelect: onLifecycle,
    });

  const onRemove = args.onRemove;
  if (onRemove !== undefined)
    actions.push({
      id: "remove",
      label: t("Remove machine"),
      icon: "Trash2",
      tone: "destructive",
      ...(args.isPrimary
        ? {
            disabled: true,
            disabledReason: t(SERVER_MACHINE_REMOVE_DISABLED_REASON),
          }
        : {}),
      onSelect: onRemove,
    });

  return actions;
}
