import { useEffect, useRef } from "react";
import { desktopNotificationResponseSchema } from "@pult/desktop-contract";
import { appToast } from "@/components/ui/app-toast";
import { formatApprovalCode } from "@/components/settings/RemoteAccessSettingsSection";
import {
  useRemoteAccessDevices,
  useRemoteAccessStatus,
} from "@/hooks/queries/remote-access-queries";
import { sdk } from "@/lib/sdk";
import {
  english,
  fillTemplate,
  useTranslate,
  type Translate,
} from "@/lib/i18n";

function toastId(deviceId: string): string {
  return `remote-access-approval-${deviceId}`;
}

export function remoteAccessApprovalTitle(
  label: string,
  t: Translate = english,
): string {
  return fillTemplate(t("Allow {device} to access Pult?"), { device: label });
}

export function RemoteAccessApprovalPrompt() {
  const t = useTranslate();
  const status = useRemoteAccessStatus();
  const enabled = status.data?.enabled === true;
  const devices = useRemoteAccessDevices({ enabled });
  const shown = useRef(new Set<string>());

  useEffect(() => {
    const pending = (devices.data?.devices ?? []).filter(
      (device) => device.status === "pending" && device.approvalCode !== null,
    );
    const pendingIds = new Set(pending.map((device) => device.id));
    for (const id of shown.current) {
      if (!pendingIds.has(id)) {
        shown.current.delete(id);
        appToast.dismiss(toastId(id));
        window.pultDesktop?.closeNotification?.(toastId(id));
      }
    }
    for (const device of pending) {
      if (shown.current.has(device.id)) continue;
      shown.current.add(device.id);
      const title = remoteAccessApprovalTitle(device.label, t);
      const body = fillTemplate(
        t("The device shows code {code}. Allow it only if you are signing in."),
        { code: formatApprovalCode(device.approvalCode ?? "") },
      );
      const allow = () =>
        void sdk.remoteAccess.approveDevice({ deviceId: device.id });
      const deny = () =>
        void sdk.remoteAccess.denyDevice({ deviceId: device.id });
      appToast.warning(title, {
        id: toastId(device.id),
        description: body,
        duration: Number.POSITIVE_INFINITY,
        action: { label: t("Allow"), onClick: allow },
        cancel: { label: t("Deny"), onClick: deny },
      });
      const desktop = window.pultDesktop;
      if (desktop?.platform === "macos" && desktop.showActionableNotification) {
        void desktop
          .showActionableNotification({
            tag: toastId(device.id),
            title,
            body,
            sound: "System",
            actions: [t("Allow"), t("Deny")],
            reply: null,
          })
          .then((response) => {
            const parsed =
              desktopNotificationResponseSchema.safeParse(response);
            if (!parsed.success) return;
            if (parsed.data.kind === "action") {
              if (parsed.data.index === 0) allow();
              else deny();
            } else if (parsed.data.kind === "click") {
              window.focus();
              desktop.focusWindow?.();
            }
          })
          .catch(() => undefined);
      }
    }
  }, [devices.data, t]);

  return null;
}
