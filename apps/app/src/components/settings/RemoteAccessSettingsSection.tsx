import { useState, type FormEvent } from "react";
import type {
  RemoteAccessDevice,
  RemoteAccessStatus,
} from "@pult/server-contract";
import { Button } from "@pult/shared-ui/button";
import { Input } from "@pult/shared-ui/input";
import { Switch } from "@pult/shared-ui/switch";
import {
  SettingsBadge,
  SettingsRow,
  SettingsRowList,
  SettingsSection,
  SettingsWithControl,
} from "@/components/ui/settings-section";
import {
  useRemoteAccessAudit,
  useRemoteAccessDevices,
  useRemoteAccessMutation,
  useRemoteAccessPasskeys,
  useRemoteAccessStatus,
} from "@/hooks/queries/remote-access-queries";
import { getMutationErrorMessage } from "@/lib/mutation-errors";
import { sdk } from "@/lib/sdk";

export function formatApprovalCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

function relativeTime(value: number | null): string {
  if (value === null) return "never";
  const minutes = Math.round((Date.now() - value) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return new Date(value).toLocaleDateString();
}

export function remoteAccessGateSummary(status: RemoteAccessStatus): string {
  if (!status.enabled) return "Off. Only this machine can open Pult.";
  if (!status.listening) return "Starting the sign-in listener…";
  if (!status.signInConfigured) {
    return "Set a password so other devices can sign in.";
  }
  const origins = status.publicOrigins.map((entry) => entry.origin);
  return origins.length > 0
    ? `Sign-in required at ${origins.join(", ")}`
    : "Sign-in is required. Turn on a public route, such as Tailscale Funnel.";
}

const AUDIT_LABELS: Record<string, string> = {
  "access-requested": "Asked for access",
  approved: "Allowed",
  denied: "Denied",
  revoked: "Revoked",
  "signed-in": "Signed in",
  "signed-out": "Signed out",
  "sign-in-failed": "Failed sign-in",
  "request-denied": "Blocked request",
  "locked-out": "Sign-in locked",
  unlocked: "Sign-in unlocked",
  "passkey-added": "Passkey added",
  "passkey-removed": "Passkey removed",
  "password-changed": "Password changed",
  "password-cleared": "Password removed",
  enabled: "Remote access on",
  disabled: "Remote access off",
};

function PasswordForm({
  onDone,
}: {
  onDone: () => void;
}) {
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const save = useRemoteAccessMutation((value: string) =>
    sdk.remoteAccess.setPassword({ password: value }),
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (password !== repeat) {
      setProblem("The passwords don't match");
      return;
    }
    setProblem(null);
    save.mutate(password, {
      onSuccess: () => {
        setPassword("");
        setRepeat("");
        onDone();
      },
      onError: (error) =>
        setProblem(
          getMutationErrorMessage({
            error,
            fallbackMessage: "Couldn't save the password",
          }),
        ),
    });
  };
  return (
    <form className="mt-2.5 flex flex-col gap-2" onSubmit={submit}>
      <Input
        type="password"
        autoComplete="new-password"
        placeholder="New password (12+ characters)"
        aria-label="New password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      <Input
        type="password"
        autoComplete="new-password"
        placeholder="Repeat password"
        aria-label="Repeat password"
        value={repeat}
        onChange={(event) => setRepeat(event.target.value)}
      />
      {problem !== null ? (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button
          size="sm"
          type="submit"
          disabled={save.isPending || password.length === 0}
        >
          {save.isPending ? "Saving…" : "Save password"}
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function DeviceRow({ device }: { device: RemoteAccessDevice }) {
  const approve = useRemoteAccessMutation((deviceId: string) =>
    sdk.remoteAccess.approveDevice({ deviceId }),
  );
  const deny = useRemoteAccessMutation((deviceId: string) =>
    sdk.remoteAccess.denyDevice({ deviceId }),
  );
  const revoke = useRemoteAccessMutation((deviceId: string) =>
    sdk.remoteAccess.revokeDevice({ deviceId }),
  );
  const pending = device.status === "pending";
  return (
    <SettingsRow data-testid={`remote-device-${device.id}`}>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-foreground">{device.label}</span>
          {device.status === "approved" ? null : (
            <SettingsBadge>
              {pending ? "Waiting for approval" : device.status}
            </SettingsBadge>
          )}
          {device.passkeyCount > 0 ? <SettingsBadge>Passkey</SettingsBadge> : null}
        </div>
        <p className="mt-0.5 text-xs text-subtle-foreground">
          {pending && device.approvalCode !== null
            ? `Code ${formatApprovalCode(device.approvalCode)} · asked ${relativeTime(device.createdAt)}`
            : `Last seen ${relativeTime(device.lastSeenAt)}${device.lastIp === null ? "" : ` · ${device.lastIp}`}`}
        </p>
      </div>
      {pending ? (
        <div className="flex shrink-0 gap-2">
          <Button
            size="sm"
            disabled={approve.isPending}
            onClick={() => approve.mutate(device.id)}
          >
            Allow
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={deny.isPending}
            onClick={() => deny.mutate(device.id)}
          >
            Deny
          </Button>
        </div>
      ) : device.status === "approved" ? (
        <Button
          size="sm"
          variant="outline"
          disabled={revoke.isPending}
          onClick={() => revoke.mutate(device.id)}
        >
          Revoke
        </Button>
      ) : null}
    </SettingsRow>
  );
}

export function RemoteAccessSettingsSection() {
  const status = useRemoteAccessStatus();
  const devices = useRemoteAccessDevices();
  const passkeys = useRemoteAccessPasskeys();
  const audit = useRemoteAccessAudit();
  const [editingPassword, setEditingPassword] = useState(false);
  const setEnabled = useRemoteAccessMutation((enabled: boolean) =>
    sdk.remoteAccess.setEnabled({ enabled }),
  );
  const clearPassword = useRemoteAccessMutation(() =>
    sdk.remoteAccess.clearPassword(),
  );
  const removePasskey = useRemoteAccessMutation((credentialId: string) =>
    sdk.remoteAccess.removePasskey({ credentialId }),
  );
  const unlock = useRemoteAccessMutation(() => sdk.remoteAccess.unlock());

  if (status.isError) {
    return (
      <SettingsSection title="Remote access">
        <p className="text-sm text-muted-foreground">
          Manage remote access from Pult on the server's machine.
        </p>
      </SettingsSection>
    );
  }
  const current = status.data;
  const visibleDevices = (devices.data?.devices ?? []).filter(
    (device) => device.status === "pending" || device.status === "approved",
  );
  return (
    <div className="space-y-6">
      <SettingsSection
        title="Remote access"
        description="Open Pult from a phone or another browser through a public address. Every device must sign in and be allowed from this machine."
        banner={
          current?.lockedUntil != null ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-lg border border-destructive/40 px-4 py-2.5 text-sm text-destructive"
            >
              <span>
                Sign-in is locked after too many failed attempts until{" "}
                {new Date(current.lockedUntil).toLocaleTimeString()}.
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={unlock.isPending}
                onClick={() => unlock.mutate(undefined)}
              >
                Unlock
              </Button>
            </div>
          ) : null
        }
      >
        <SettingsWithControl
          label="Allow sign-in from other devices"
          description={
            current === undefined
              ? "Loading…"
              : remoteAccessGateSummary(current)
          }
        >
          <Switch
            checked={current?.enabled ?? false}
            disabled={current === undefined || setEnabled.isPending}
            onCheckedChange={(enabled) => setEnabled.mutate(enabled)}
            aria-label="Allow sign-in from other devices"
          />
        </SettingsWithControl>
      </SettingsSection>

      <SettingsSection
        title="Sign-in methods"
        description="A new device signs in with the password once, then can add a passkey for Face ID."
      >
        <SettingsRowList>
          <div className="py-2.5 first:pt-0 last:pb-0">
            <SettingsWithControl
              label="Password"
              description={
                current?.passwordSet
                  ? "Set. Change it here or with pult remote password set."
                  : "Not set. Set it only from this machine."
              }
            >
              <div className="flex gap-2">
                {current?.passwordSet ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={clearPassword.isPending}
                    onClick={() => clearPassword.mutate(undefined)}
                  >
                    Remove
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setEditingPassword(true)}
                  disabled={editingPassword}
                >
                  {current?.passwordSet ? "Change" : "Set password"}
                </Button>
              </div>
            </SettingsWithControl>
            {editingPassword ? (
              <PasswordForm onDone={() => setEditingPassword(false)} />
            ) : null}
          </div>
          {(passkeys.data?.passkeys ?? []).map((passkey) => (
            <SettingsRow key={passkey.credentialId}>
              <div className="min-w-0 flex-1">
                <span className="text-foreground">
                  Passkey · {passkey.deviceLabel}
                </span>
                <p className="mt-0.5 text-xs text-subtle-foreground">
                  Last used {relativeTime(passkey.lastUsedAt)}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                disabled={removePasskey.isPending}
                onClick={() => removePasskey.mutate(passkey.credentialId)}
              >
                Remove
              </Button>
            </SettingsRow>
          ))}
        </SettingsRowList>
      </SettingsSection>

      <SettingsSection
        title="Devices"
        description="Devices waiting for approval show the same code on their screen."
      >
        {visibleDevices.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No devices have signed in yet.
          </p>
        ) : (
          <SettingsRowList>
            {visibleDevices.map((device) => (
              <DeviceRow key={device.id} device={device} />
            ))}
          </SettingsRowList>
        )}
      </SettingsSection>

      <SettingsSection title="Recent activity">
        {(audit.data?.entries ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No activity yet.</p>
        ) : (
          <SettingsRowList>
            {(audit.data?.entries ?? []).map((entry) => (
              <SettingsRow key={entry.id} className="text-xs">
                <span className="min-w-0 flex-1 truncate text-foreground">
                  {AUDIT_LABELS[entry.event] ?? entry.event}
                  {entry.detail === null ? "" : ` · ${entry.detail}`}
                </span>
                <span className="shrink-0 text-subtle-foreground">
                  {entry.ip ?? ""} {relativeTime(entry.at)}
                </span>
              </SettingsRow>
            ))}
          </SettingsRowList>
        )}
      </SettingsSection>
    </div>
  );
}
