import { useState } from "react";
import { experimental_useUiPreference as useUiPreference } from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Application } from "../../contract";
import { panelLanguage } from "../panel/language";
import { errorText, useMrDashboardMutation, useSettingsView } from "../queries";
import { ORIGIN_LABEL } from "./copy";
import { ChoiceDropdown, InlineError } from "./settings-rows";

function AddProjectForm({
  sources,
  onDone,
}: {
  sources: readonly { id: string; host: string }[];
  onDone: () => void;
}) {
  const [projectPath, setProjectPath] = useState("");
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const add = useMrDashboardMutation("addApplicationPath");
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        add
          .mutate({ sourceId, projectPath })
          .then(onDone, (cause: unknown) => setError(errorText(cause)));
      }}
    >
      <Input
        autoFocus
        className="h-7 w-64 text-xs"
        value={projectPath}
        placeholder="group/project"
        aria-label="Project path"
        onChange={(event) => setProjectPath(event.target.value)}
      />
      {sources.length > 1 ? (
        <ChoiceDropdown
          label="Source"
          value={sourceId}
          options={sources.map((source) => ({
            value: source.id,
            label: source.host,
          }))}
          onSelect={setSourceId}
        />
      ) : null}
      <Button type="submit" size="sm" disabled={add.isPending}>
        Add
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onDone}>
        Cancel
      </Button>
      <div className="w-full">
        <InlineError message={error} />
      </div>
    </form>
  );
}

function ApplicationRow({ application }: { application: Application }) {
  const set = useMrDashboardMutation("setApplication");
  const remove = useMrDashboardMutation("removeApplicationPath");
  const [error, setError] = useState<string | null>(null);
  const { t } = panelLanguage(useUiPreference("appearance.language"));
  const startThreadBlocked =
    application.projectId === null
      ? t("Add this project to Pult first.")
      : application.watchByDefault
        ? null
        : t("Turn on Watch first.");
  function save(next: {
    showInDashboard?: boolean;
    watchByDefault?: boolean;
    startThreadOnWatch?: boolean;
  }) {
    setError(null);
    const watchByDefault = next.watchByDefault ?? application.watchByDefault;
    set
      .mutate({
        applicationId: application.id,
        showInDashboard: next.showInDashboard ?? application.showInDashboard,
        watchByDefault,
        startThreadOnWatch:
          watchByDefault &&
          (next.startThreadOnWatch ?? application.startThreadOnWatch),
      })
      .catch((cause: unknown) => setError(errorText(cause)));
  }
  return (
    <TableRow>
      <TableCell className="py-2 text-sm text-foreground">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">{application.name}</span>
          <span className="shrink-0 text-xs text-subtle-foreground">
            {ORIGIN_LABEL[application.origin]}
          </span>
          {application.origin === "extra" ? (
            <Button
              size="icon"
              variant="ghost"
              className="size-6 text-muted-foreground"
              aria-label={`Remove ${application.projectPath}`}
              disabled={remove.isPending}
              onClick={() => {
                remove
                  .mutate({ applicationId: application.id })
                  .catch((cause: unknown) => setError(errorText(cause)));
              }}
            >
              <Icon name="X" className="size-3.5" />
            </Button>
          ) : null}
        </div>
        <InlineError message={error} />
      </TableCell>
      <TableCell className="py-2 font-mono text-xs text-muted-foreground">
        {application.projectPath}
      </TableCell>
      <TableCell className="py-2">
        <Switch
          checked={application.showInDashboard}
          aria-label={`Show ${application.name} in dashboard`}
          onCheckedChange={(checked) => save({ showInDashboard: checked })}
        />
      </TableCell>
      <TableCell className="py-2">
        <Switch
          checked={application.watchByDefault}
          aria-label={`Watch new merge requests of ${application.name} by default`}
          onCheckedChange={(checked) => save({ watchByDefault: checked })}
        />
      </TableCell>
      <TableCell className="py-2">
        <span title={startThreadBlocked ?? undefined}>
          <Switch
            checked={application.startThreadOnWatch}
            disabled={startThreadBlocked !== null}
            aria-label={t(
              "Start a thread for merge requests of {name}",
            ).replace("{name}", application.name)}
            onCheckedChange={(checked) => save({ startThreadOnWatch: checked })}
          />
        </span>
      </TableCell>
    </TableRow>
  );
}

export function ApplicationsSection() {
  const view = useSettingsView();
  const [adding, setAdding] = useState(false);
  const { t } = panelLanguage(useUiPreference("appearance.language"));
  const data = view.data;
  if (data === undefined)
    return view.error !== null ? (
      <InlineError message={errorText(view.error)} />
    ) : (
      <Skeleton className="h-24 w-full rounded-lg" />
    );
  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="h-8 text-xs font-normal text-subtle-foreground">
                Application
              </TableHead>
              <TableHead className="h-8 text-xs font-normal text-subtle-foreground">
                Repository
              </TableHead>
              <TableHead className="h-8 text-xs font-normal text-subtle-foreground">
                Show in dashboard
              </TableHead>
              <TableHead className="h-8 text-xs font-normal text-subtle-foreground">
                Watch
              </TableHead>
              <TableHead className="h-8 text-xs font-normal text-subtle-foreground">
                {t("Start thread")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.applications.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="py-3 text-xs text-muted-foreground"
                >
                  {data.sources.length === 0
                    ? "Add a source to find applications."
                    : "No merge requests synced yet, and no Pult project has a remote on a connected source."}
                </TableCell>
              </TableRow>
            ) : (
              data.applications.map((application) => (
                <ApplicationRow
                  key={application.id}
                  application={application}
                />
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <p
        data-settings-anchor="Start thread"
        className="text-xs text-muted-foreground"
      >
        {t(
          "Start thread: when your watched merge request gets a failed pipeline or conflicts and no thread is on its branch, Pult starts one in a new worktree.",
        )}
      </p>
      {adding ? (
        <AddProjectForm
          sources={data.sources}
          onDone={() => setAdding(false)}
        />
      ) : (
        <p className="text-xs text-muted-foreground">
          Projects with your merge requests and Pult projects with a remote on a
          connected source appear here automatically.{" "}
          {data.sources.length > 0 ? (
            <button
              type="button"
              className="underline underline-offset-2 hover:text-foreground"
              onClick={() => setAdding(true)}
            >
              Add project…
            </button>
          ) : null}
        </p>
      )}
    </div>
  );
}
