import type { ServerAccessStatus } from "@pult/server-contract";
import { isLocalOnlyUrl } from "@/lib/loopback-hostname";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Button } from "@pult/shared-ui/button";
import { getPluginConfigurationRoutePath } from "@/lib/route-paths";
import { Icon } from "@pult/shared-ui/icon";
import { Input } from "@pult/shared-ui/input";
import { COARSE_POINTER_INPUT_HEIGHT_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import { OptionPicker } from "@/components/pickers/OptionPicker";
import { useSystemConfig } from "@/hooks/queries/system-queries";
import { useUpdateGeneralSettings } from "@/hooks/mutations/settings-mutations";
import { getMutationErrorMessage } from "@/lib/mutation-errors";
import { SettingsWithControl } from "@/components/ui/settings-section";
import { machineServerAccessBlockedReason } from "@/components/machines/machine-server-access";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { fillTemplate, useTranslate } from "@/lib/i18n";

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export interface MachineAccessState {
  access: ServerAccessStatus | undefined;
  disabled: boolean;
  draft: string | null;
  error: string | null;
  effective: ServerAccessStatus["providers"][number] | undefined;
  configurationMessage: string | null;
  saving: boolean;
  selected: string;
  value: string;
  editDraft: (next: string) => void;
  selectProvider: (providerId: string) => void;
  commitUrl: () => Promise<void>;
}

function useMachineAccess(): MachineAccessState {
  const t = useTranslate();
  const config = useSystemConfig();
  const update = useUpdateGeneralSettings();
  const settings = config.data?.generalSettings;
  const access = config.data?.serverAccess;
  const value = settings?.machineServerUrl ?? "";
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const disabled = !settings;
  const savedProviderId = access?.defaultProviderId ?? "direct";
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(
    null,
  );
  if (selectedProviderId !== null && selectedProviderId === savedProviderId) {
    setSelectedProviderId(null);
  }
  const selected = selectedProviderId ?? savedProviderId;
  const effective = access?.providers.find(
    (provider) => provider.id === selected,
  );
  return {
    access,
    disabled,
    draft,
    error,
    effective,
    configurationMessage: machineServerAccessBlockedReason(access, selected),
    saving: update.isPending,
    selected,
    value,
    editDraft: (next: string) => {
      setDraft(next);
      setError(null);
    },
    selectProvider: (providerId: string) => {
      if (!settings || providerId === selected) return;
      setSelectedProviderId(providerId);
      update.mutate(
        { defaultMachineAccess: providerId },
        { onError: () => setSelectedProviderId(null) },
      );
    },
    commitUrl: async () => {
      if (!settings || draft === null) return;
      const url = draft.trim();
      if (url) {
        const parsed = parseUrl(url);
        if (
          parsed === null ||
          !["http:", "https:"].includes(parsed.protocol) ||
          parsed.username ||
          parsed.password
        ) {
          setError(t("Enter a valid HTTP or HTTPS URL without credentials"));
          return;
        }
        if (isLocalOnlyUrl(url)) {
          setError(
            t(
              "Other machines cannot reach localhost. Use a domain or shared-network address.",
            ),
          );
          return;
        }
      }
      const machineServerUrl = url || null;
      try {
        await update.mutateAsync({ machineServerUrl });
      } catch (saveError) {
        setError(
          getMutationErrorMessage({
            error: saveError,
            fallbackMessage: t("Couldn't save the address."),
          }),
        );
        return;
      }
      setDraft(null);
      setError(null);
    },
  };
}

export function MachineAccessSettings({
  children,
  title = "Machine access",
}: {
  children?: (pluginId: string | null) => ReactNode;
  title?: string;
}) {
  const machineAccess = useMachineAccess();
  return (
    <MachineAccessSettingsContent machineAccess={machineAccess} title={title}>
      {children?.(
        machineAccess.selected === "direct"
          ? null
          : (machineAccess.effective?.pluginId ?? null),
      )}
    </MachineAccessSettingsContent>
  );
}

export function MachineAccessSettingsContent({
  machineAccess,
  children,
  title = "Machine access",
}: {
  machineAccess: MachineAccessState;
  children?: ReactNode;
  title?: string;
}) {
  const t = useTranslate();
  return (
    <section aria-label={t(title)} className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold">{t(title)}</h2>
        <p className="mt-1 text-xs text-subtle-foreground">
          {t("Choose how your devices reach this Pult server.")}
        </p>
      </div>
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="px-4 py-3">
          {machineAccess.access === undefined ? (
            <p
              role="status"
              className="flex h-8 items-center gap-2 text-xs text-subtle-foreground"
            >
              <Icon
                name="Spinner"
                className="size-3.5 motion-safe:animate-spin"
              />
              {t("Loading connection settings…")}
            </p>
          ) : (
            <>
              {machineAccess.selected !== "direct" &&
              machineAccess.effective ? (
                <MachineAccessStatus
                  machineAccess={machineAccess}
                  methodPicker={
                    <MachineAccessMethodPicker
                      machineAccess={machineAccess}
                      align="start"
                    />
                  }
                />
              ) : (
                <div className="space-y-3">
                  <div className="flex">
                    <MachineAccessMethodPicker
                      machineAccess={machineAccess}
                      align="start"
                    />
                  </div>
                  <MachineAccessDetails machineAccess={machineAccess} />
                </div>
              )}
              {children}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

export function MachineAccessControls({
  onNavigate,
}: {
  onNavigate?: () => void;
}) {
  const machineAccess = useMachineAccess();
  return (
    <MachineAccessControlsContent
      machineAccess={machineAccess}
      onNavigate={onNavigate}
    />
  );
}

export function MachineAccessControlsContent({
  machineAccess,
  onNavigate,
}: {
  machineAccess: MachineAccessState;
  onNavigate?: () => void;
}) {
  const t = useTranslate();
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-normal text-foreground">
          {t("Connection method")}
        </span>
        <MachineAccessMethodPicker machineAccess={machineAccess} />
      </div>
      <MachineAccessDetails
        machineAccess={machineAccess}
        onNavigate={onNavigate}
      />
    </div>
  );
}

function MachineAccessMethodPicker({
  machineAccess,
  align = "end",
}: {
  machineAccess: MachineAccessState;
  align?: "start" | "end";
}) {
  const t = useTranslate();
  const { access, disabled, selected } = machineAccess;
  return (
    <OptionPicker
      modal={false}
      label={t("Connection method")}
      value={selected}
      displayOverride={
        access && !machineAccess.effective
          ? { label: t("Unavailable method") }
          : undefined
      }
      disabled={disabled}
      showChevronWhenDisabled
      align={align}
      className={align === "start" ? "-ml-1" : undefined}
      options={(access?.providers ?? []).map((provider) => ({
        value: provider.id,
        label: provider.displayName,
        description: provider.description,
      }))}
      onChange={machineAccess.selectProvider}
    />
  );
}

function MachineAccessDetails({
  machineAccess,
  onNavigate,
}: {
  machineAccess: MachineAccessState;
  onNavigate?: () => void;
}) {
  const t = useTranslate();
  const { access, disabled, draft, effective, error, saving, selected, value } =
    machineAccess;
  return (
    <>
      {selected !== "direct" && effective !== undefined && (
        <MachineAccessStatus
          machineAccess={machineAccess}
          onNavigate={onNavigate}
        />
      )}
      {selected !== "direct" && effective === undefined && (
        <p className="text-xs text-subtle-foreground">
          {t(
            "This connection method is not installed. Choose another method above.",
          )}
        </p>
      )}
      {selected === "direct" && (
        <SettingsWithControl
          label="Server address"
          description="Use your own domain or an address on a shared network. Your devices must be able to reach this address; localhost won’t work."
          controlPlacement="below"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="min-w-0 flex-1 basis-48"
              aria-label={t("Server address")}
              aria-invalid={error !== null}
              value={draft ?? value}
              placeholder={access?.effectiveUrl ?? "https://pult.example.com"}
              disabled={disabled}
              onChange={(event) => machineAccess.editDraft(event.target.value)}
              onKeyDown={(event) => {
                if (isNonImeKey(event, "Enter")) void machineAccess.commitUrl();
              }}
            />
            <Button
              variant="outline"
              className={COARSE_POINTER_INPUT_HEIGHT_CLASS}
              disabled={disabled || draft === null || draft.trim() === value}
              onClick={() => void machineAccess.commitUrl()}
            >
              {t(saving ? "Saving…" : "Save")}
            </Button>
          </div>
          {error !== null && (
            <p role="alert" className="mt-2 text-xs text-destructive-text">
              {error}
            </p>
          )}
        </SettingsWithControl>
      )}
    </>
  );
}

function MachineAccessStatus({
  machineAccess,
  onNavigate,
  methodPicker,
}: {
  machineAccess: MachineAccessState;
  onNavigate?: () => void;
  methodPicker?: ReactNode;
}) {
  const t = useTranslate();
  const { effective, configurationMessage } = machineAccess;
  if (!effective) return null;
  const ready = configurationMessage === null;
  const setup =
    effective.availability?.status === "setup-required" &&
    effective.pluginId !== null;
  return (
    <div className="space-y-0">
      <div
        className={
          setup
            ? "flex flex-col items-start gap-2"
            : "flex min-h-7 items-center justify-between gap-3"
        }
      >
        {methodPicker}
        {setup && (
          <p className="max-w-xl text-xs text-subtle-foreground">
            {effective.description}{" "}
            {configurationMessage === null ? null : t(configurationMessage)}
          </p>
        )}
        {effective.pluginId !== null && (
          <Button
            variant={setup ? "default" : "link"}
            size="sm"
            className={
              setup
                ? "shrink-0"
                : "h-7 shrink-0 px-3 font-normal text-subtle-foreground no-underline hover:text-subtle-foreground hover:no-underline"
            }
            asChild
          >
            <Link
              onClick={onNavigate}
              to={getPluginConfigurationRoutePath({
                pluginId: effective.pluginId,
              })}
            >
              {setup ? (
                <>
                  {fillTemplate(t("Set up {name}"), {
                    name: effective.displayName,
                  })}
                  <Icon name="ArrowRight" />
                </>
              ) : (
                t("Manage")
              )}
            </Link>
          </Button>
        )}
      </div>
      {!setup && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
          <p className="inline-flex shrink-0 items-center gap-1.5 font-medium">
            {ready ? (
              <span
                className="size-1.5 shrink-0 rounded-full bg-success"
                aria-hidden="true"
              />
            ) : null}
            {t(ready ? "Ready" : "Unavailable")}
          </p>
          <p className="min-w-0 break-words text-subtle-foreground [overflow-wrap:anywhere]">
            {configurationMessage !== null
              ? t(configurationMessage)
              : effective.availability?.status === "available"
                ? (effective.availability.serverUrl ??
                  t("Ready to connect devices."))
                : t("Ready to connect devices.")}
          </p>
        </div>
      )}
    </div>
  );
}
