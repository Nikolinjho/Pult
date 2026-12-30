import { useEffect, useId, useRef, useState } from "react";
import {
  definePluginApp,
  experimental_useUiPreference,
  useRpc,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { isNonImeKey } from "@/lib/ime-keyboard";
import type { AutoCheckView, autoCheckContract } from "./contracts.js";

type SaveState = "idle" | "saving" | "saved" | "failed" | "invalid";
type SaveProject = (change: {
  enabled?: boolean;
  url?: string;
}) => Promise<{ enabled: boolean; url: string | null }>;

const RUSSIAN: Record<string, string> = {
  "Interface check": "Проверка интерфейса",
  "After an agent changes the interface, it opens the page in a Pult tab, looks at it, reads the page errors and fixes what it broke. The last image goes into the reply.":
    "После правки интерфейса агент открывает страницу во вкладке Pult, смотрит на неё, читает ошибки и чинит то, что сломал. Последний снимок он прикладывает к ответу.",
  "Applies to new threads. Start the application yourself: the agent does not start it for this check.":
    "Действует в новых тредах. Приложение запусти сам: для этой проверки агент его не запускает.",
  "Loading projects…": "Загружаем проекты…",
  "Couldn't load the projects.": "Не удалось загрузить проекты.",
  Retry: "Повторить",
  "No projects yet.": "Проектов пока нет.",
  "Check the interface in {project}": "Проверять интерфейс в {project}",
  "Page address for {project}": "Адрес страницы для {project}",
  "Page address": "Адрес страницы",
  "If empty, the agent takes the address from the task.":
    "Если поле пустое, агент возьмёт адрес из задачи.",
  "Enter a full address that starts with http:// or https://, without a user name or password.":
    "Введи полный адрес с http:// или https://, без имени пользователя и пароля.",
  "Couldn't save. The previous setting is still in use.":
    "Не удалось сохранить. Действует прежняя настройка.",
  "Saving…": "Сохраняем…",
  Saved: "Сохранено",
};

function useTranslate(): (
  text: string,
  values?: Record<string, string>,
) => string {
  const russian = experimental_useUiPreference("appearance.language") === "ru";
  return (text, values = {}) =>
    Object.entries(values).reduce(
      (result, [name, value]) => result.replaceAll(`{${name}}`, () => value),
      russian ? (RUSSIAN[text] ?? text) : text,
    );
}

function isPageAddress(value: string): boolean {
  if (value === "") return true;
  if (!URL.canParse(value) || value.length > 2000) return false;
  const url = new URL(value);
  return (
    (url.protocol === "http:" || url.protocol === "https:") &&
    url.username === "" &&
    url.password === ""
  );
}

function ProjectRow({
  project,
  save,
}: {
  project: AutoCheckView;
  save: SaveProject;
}) {
  const t = useTranslate();
  const messageId = useId();
  const [enabled, setEnabled] = useState(project.enabled);
  const [address, setAddress] = useState(project.url ?? "");
  const [state, setState] = useState<SaveState>("idle");
  const saved = useRef({ enabled: project.enabled, url: project.url ?? "" });
  const revision = useRef(0);

  function submit(change: { enabled?: boolean; url?: string }) {
    const current = ++revision.current;
    setState("saving");
    void save(change).then(
      (result) => {
        saved.current = { enabled: result.enabled, url: result.url ?? "" };
        if (revision.current !== current) return;
        setEnabled(result.enabled);
        if (change.url !== undefined) setAddress(result.url ?? "");
        setState("saved");
      },
      () => {
        if (revision.current !== current) return;
        setEnabled(saved.current.enabled);
        setState("failed");
      },
    );
  }

  function commitAddress() {
    const url = address.trim();
    if (!isPageAddress(url)) {
      setState("invalid");
      return;
    }
    if (url === saved.current.url) {
      if (state === "invalid" || state === "failed") setState("idle");
      return;
    }
    submit({ url });
  }

  const failed = state === "failed" || state === "invalid";
  const message =
    state === "invalid"
      ? t(
          "Enter a full address that starts with http:// or https://, without a user name or password.",
        )
      : state === "failed"
        ? t("Couldn't save. The previous setting is still in use.")
        : state === "saving"
          ? t("Saving…")
          : state === "saved"
            ? t("Saved")
            : enabled
              ? t("If empty, the agent takes the address from the task.")
              : "";

  return (
    <li className="space-y-2 py-3">
      <div className="flex items-center justify-between gap-4">
        <span className="min-w-0 truncate text-sm font-medium text-foreground">
          {project.name}
        </span>
        <Switch
          size="default"
          checked={enabled}
          aria-label={t("Check the interface in {project}", {
            project: project.name,
          })}
          onCheckedChange={(next) => {
            setEnabled(next);
            submit({ enabled: next });
          }}
        />
      </div>
      {enabled ? (
        <Input
          type="url"
          inputMode="url"
          aria-label={t("Page address for {project}", {
            project: project.name,
          })}
          aria-describedby={messageId}
          aria-invalid={state === "invalid"}
          placeholder="http://localhost:3000"
          value={address}
          onBlur={commitAddress}
          onChange={(event) => {
            setAddress(event.target.value);
            if (state !== "saving") setState("idle");
          }}
          onKeyDown={(event) => {
            if (isNonImeKey(event, "Enter")) commitAddress();
          }}
        />
      ) : null}
      <p
        id={messageId}
        className={
          message === ""
            ? "sr-only"
            : failed
              ? "text-xs text-destructive-text"
              : "text-xs text-muted-foreground"
        }
        role={failed ? "alert" : "status"}
      >
        {message}
      </p>
    </li>
  );
}

function AutoCheckSettings() {
  const rpc = useRpc<typeof autoCheckContract>();
  const t = useTranslate();
  const [projects, setProjects] = useState<AutoCheckView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    void rpc.call("autoCheckList", {}).then(
      (result) => {
        if (!current) return;
        setProjects(result.projects);
        setFailed(false);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [rpc, attempt]);

  return (
    <div className="w-full space-y-3">
      <div className="space-y-1">
        <h3 className="text-sm font-medium text-foreground">
          {t("Interface check")}
        </h3>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t(
            "After an agent changes the interface, it opens the page in a Pult tab, looks at it, reads the page errors and fixes what it broke. The last image goes into the reply.",
          )}
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t(
            "Applies to new threads. Start the application yourself: the agent does not start it for this check.",
          )}
        </p>
      </div>
      {projects !== null ? (
        projects.length > 0 ? (
          <ul className="divide-y divide-border/60">
            {projects.map((project) => (
              <ProjectRow
                key={project.projectId}
                project={project}
                save={(change) =>
                  rpc.call("autoCheckSet", {
                    projectId: project.projectId,
                    ...change,
                  })
                }
              />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("No projects yet.")}
          </p>
        )
      ) : failed ? (
        <div
          className="flex flex-wrap items-center gap-2 text-sm text-destructive-text"
          role="alert"
        >
          {t("Couldn't load the projects.")}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setFailed(false);
              setAttempt((value) => value + 1);
            }}
          >
            {t("Retry")}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground" role="status">
          {t("Loading projects…")}
        </p>
      )}
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.settingsSection({
    id: "interface-check",
    component: AutoCheckSettings,
  });
});
