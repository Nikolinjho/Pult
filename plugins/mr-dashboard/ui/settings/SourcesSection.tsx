import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { SourceAuth, SourceStatus } from "../../contract";
import { errorText, useMrDashboardMutation, useSettingsView } from "../queries";
import { InlineError, SettingRow, SettingsCard } from "./settings-rows";

interface SourceDraft {
  sourceId: string | null;
  host: string;
  mode: SourceAuth["mode"];
  token: string;
  service: string;
  account: string;
}

function draftFor(source: SourceStatus | null): SourceDraft {
  if (source === null)
    return {
      sourceId: null,
      host: "",
      mode: "token",
      token: "",
      service: "",
      account: "",
    };
  return {
    sourceId: source.id,
    host: source.host,
    mode: source.auth.mode,
    token: "",
    service: source.auth.mode === "keychain" ? source.auth.service : "",
    account: source.auth.mode === "keychain" ? (source.auth.account ?? "") : "",
  };
}

function hostLabel(host: string): string {
  try {
    return new URL(host).host;
  } catch {
    return host;
  }
}

export function authSummary(source: SourceStatus): string {
  const auth =
    source.auth.mode === "keychain"
      ? `Token in macOS Keychain (service ${source.auth.service}${source.auth.account === null ? "" : `, account ${source.auth.account}`}).`
      : source.hasToken
        ? "Token stored in Pult."
        : "No token stored.";
  return `${auth} Needs read_api, or api to approve and reply. Requests come from the machine running Pult, so a VPN may be required.`;
}

export function ConnectionStatus({ source }: { source: SourceStatus }) {
  const connection = source.connection;
  if (connection.state === "connected")
    return (
      <span className="flex items-center gap-1.5 text-xs text-success-foreground">
        <span aria-hidden className="size-1.5 rounded-full bg-current" />
        Connected as {connection.user.username}
      </span>
    );
  if (connection.state === "error")
    return (
      <span
        className="flex max-w-56 items-center gap-1.5 text-xs text-destructive-text"
        title={connection.error.message}
      >
        <span
          aria-hidden
          className="size-1.5 shrink-0 rounded-full bg-current"
        />
        <span className="truncate">
          {connection.error.kind === "unreachable"
            ? `Can't reach ${hostLabel(source.host)}`
            : connection.error.message}
        </span>
      </span>
    );
  return <span className="text-xs text-muted-foreground">Not checked</span>;
}

function SourceForm({
  initial,
  onDone,
}: {
  initial: SourceStatus | null;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState(() => draftFor(initial));
  const [error, setError] = useState<string | null>(null);
  const save = useMrDashboardMutation("saveSource");
  const remove = useMrDashboardMutation("removeSource");
  const busy = save.isPending || remove.isPending;

  function submit() {
    setError(null);
    const auth: SourceAuth =
      draft.mode === "keychain"
        ? {
            mode: "keychain",
            service: draft.service.trim(),
            account: draft.account.trim() === "" ? null : draft.account.trim(),
          }
        : { mode: "token" };
    save
      .mutate({
        sourceId: draft.sourceId,
        kind: "gitlab",
        host: draft.host,
        auth,
        token:
          draft.mode === "token" && draft.token !== "" ? draft.token : null,
      })
      .then(onDone, (cause: unknown) => setError(errorText(cause)));
  }

  function removeSource() {
    if (draft.sourceId === null) return;
    setError(null);
    remove
      .mutate({ sourceId: draft.sourceId })
      .then(onDone, (cause: unknown) => setError(errorText(cause)));
  }

  return (
    <form
      className="space-y-3 py-2.5 first:pt-0 last:pb-0"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="text-sm text-foreground">
        {initial === null ? "Add GitLab source" : `GitLab · ${initial.host}`}
      </div>
      <label className="block space-y-1">
        <span className="text-xs text-muted-foreground">Address</span>
        <Input
          value={draft.host}
          placeholder="https://gitlab.example.com"
          autoComplete="off"
          onChange={(event) => setDraft({ ...draft, host: event.target.value })}
        />
      </label>
      <div className="space-y-1">
        <span className="text-xs text-muted-foreground">Token</span>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={draft.mode}
          onValueChange={(value) => {
            if (value === "token" || value === "keychain")
              setDraft({ ...draft, mode: value });
          }}
        >
          <ToggleGroupItem value="token">Stored in Pult</ToggleGroupItem>
          <ToggleGroupItem value="keychain">macOS Keychain</ToggleGroupItem>
        </ToggleGroup>
      </div>
      {draft.mode === "token" ? (
        <label className="block space-y-1">
          <span className="text-xs text-muted-foreground">
            Personal access token
          </span>
          <Input
            type="password"
            value={draft.token}
            autoComplete="off"
            placeholder={
              initial?.hasToken === true
                ? "Stored. Leave empty to keep it"
                : "glpat-…"
            }
            onChange={(event) =>
              setDraft({ ...draft, token: event.target.value })
            }
          />
        </label>
      ) : (
        <div className="flex flex-wrap gap-2">
          <label className="block min-w-40 flex-1 space-y-1">
            <span className="text-xs text-muted-foreground">Service</span>
            <Input
              value={draft.service}
              autoComplete="off"
              placeholder="gitlab-token"
              onChange={(event) =>
                setDraft({ ...draft, service: event.target.value })
              }
            />
          </label>
          <label className="block min-w-40 flex-1 space-y-1">
            <span className="text-xs text-muted-foreground">
              Account (optional)
            </span>
            <Input
              value={draft.account}
              autoComplete="off"
              onChange={(event) =>
                setDraft({ ...draft, account: event.target.value })
              }
            />
          </label>
        </div>
      )}
      <InlineError message={error} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {save.isPending ? "Connecting…" : "Save"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={onDone}
        >
          Cancel
        </Button>
        {draft.sourceId === null ? null : (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="ml-auto text-destructive-text"
            disabled={busy}
            onClick={removeSource}
          >
            Remove source
          </Button>
        )}
      </div>
    </form>
  );
}

export function SourcesSection() {
  const view = useSettingsView();
  const check = useMrDashboardMutation("checkSource");
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const sources = view.data?.sources;
  if (sources === undefined)
    return view.error !== null ? (
      <InlineError message={errorText(view.error)} />
    ) : (
      <SettingsCard>
        <Skeleton className="h-10 w-full" />
      </SettingsCard>
    );

  return (
    <div className="space-y-2">
      <SettingsCard>
        {sources.map((source) =>
          editing === source.id ? (
            <SourceForm
              key={source.id}
              initial={source}
              onDone={() => setEditing(null)}
            />
          ) : (
            <SettingRow
              key={source.id}
              label={`GitLab · ${source.host}`}
              description={authSummary(source)}
            >
              <ConnectionStatus source={source} />
              {source.connection.state === "error" ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={check.isPending}
                  onClick={() => {
                    check.mutate({ sourceId: source.id }).catch(() => {});
                  }}
                >
                  Retry
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                onClick={() => setEditing(source.id)}
              >
                Edit…
              </Button>
            </SettingRow>
          ),
        )}
        {editing === "new" ? (
          <SourceForm initial={null} onDone={() => setEditing(null)} />
        ) : null}
        <SettingRow
          label="GitHub"
          description="Uses the GitHub plugin's sign-in. Not available as a source yet."
        >
          <Button size="sm" variant="outline" disabled>
            Connect
          </Button>
        </SettingRow>
      </SettingsCard>
      {editing === "new" ? null : (
        <button
          type="button"
          className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
          onClick={() => setEditing("new")}
        >
          Add source…
        </button>
      )}
    </div>
  );
}
