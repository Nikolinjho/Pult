import {
  settingDescriptions,
  AI_TASK_ROWS,
  type AiTaskRow,
} from "./setting-descriptions";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  threadTitleInstructionsSchema,
  type AiServiceSelection,
  type AiTask,
  type AiTextTask,
} from "@pult/domain";
import type {
  SetAiServiceSelectionRequest,
  SystemAiService,
  SystemAiServicesResponse,
  TestAiServiceResponse,
} from "@pult/server-contract";
import { Button } from "@pult/shared-ui/button";
import { Textarea } from "@pult/shared-ui/textarea";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import {
  SettingsSection,
  SettingsWithControl,
} from "@/components/ui/settings-section";
import { appToast } from "@/components/ui/app-toast";
import { useSystemAiServices } from "@/hooks/queries/system-queries";
import { writeCachedAiServices } from "@/hooks/cache-owners/system-config-cache-owner";
import { sdk } from "@/lib/sdk";
import { english, fillTemplate, useLanguage, type Translate } from "@/lib/i18n";
import { useSettingsTranslate } from "./settings-i18n";
import {
  useTextSettingDraft,
  type TextSettingProps,
} from "./useTextSettingDraft";
import {
  ChoiceDropdownSetting,
  type ChoiceDropdownOption,
} from "./ChoiceDropdownSetting";

type AiTaskTestResult = TestAiServiceResponse | { ok: false; message: string };

const AUTOMATIC_KEY = "automatic";
const OFF_KEY = "off";

function serviceKey(service: Pick<SystemAiService, "id" | "pluginId">): string {
  return `service:${service.pluginId}:${service.id}`;
}

function selectionKey(selection: AiServiceSelection): string {
  return selection.mode === "service"
    ? serviceKey({ id: selection.serviceId, pluginId: selection.pluginId })
    : selection.mode;
}

export function automaticServiceFor(
  view: SystemAiServicesResponse,
  task: AiTask,
): SystemAiService | null {
  return (
    view.services
      .filter(
        (service) =>
          service.automaticRank !== null &&
          service.tasks.includes(task) &&
          service.status.ready,
      )
      .sort((a, b) => (a.automaticRank ?? 0) - (b.automaticRank ?? 0))[0] ??
    null
  );
}

function serviceDescription(service: SystemAiService, t: Translate): string {
  return service.status.ready
    ? fillTemplate(t("From the {plugin} plugin."), { plugin: service.pluginId })
    : service.status.message;
}

export function aiTaskOptions(
  view: SystemAiServicesResponse,
  row: AiTaskRow,
  t: Translate = english,
): ChoiceDropdownOption[] {
  const automatic = automaticServiceFor(view, row.task);
  return [
    {
      key: AUTOMATIC_KEY,
      title: "Automatic",
      description:
        automatic === null
          ? t("No service is available right now.")
          : fillTemplate(t("Currently using {name}."), {
              name: automatic.displayName,
            }),
    },
    ...view.services
      .filter((service) => service.tasks.includes(row.task))
      .map((service) => ({
        key: serviceKey(service),
        title: service.displayName,
        description: serviceDescription(service, t),
      })),
    { key: OFF_KEY, title: "Off", description: row.offDescription },
  ];
}

function selectionFromKey(
  view: SystemAiServicesResponse,
  key: string,
): AiServiceSelection | null {
  if (key === AUTOMATIC_KEY) return { mode: "automatic" };
  if (key === OFF_KEY) return { mode: "off" };
  const service = view.services.find(
    (candidate) => serviceKey(candidate) === key,
  );
  return service === undefined
    ? null
    : { mode: "service", pluginId: service.pluginId, serviceId: service.id };
}

function rowDescription(
  view: SystemAiServicesResponse,
  row: AiTaskRow,
  testResult: AiTaskTestResult | undefined,
  t: Translate,
): string {
  const selection = view.selections[row.task];
  let current = "";
  if (selection.mode === "automatic") {
    const automatic = automaticServiceFor(view, row.task);
    current =
      automatic === null
        ? ` ${t("Pult is using its default behavior because no service is available.")}`
        : ` ${fillTemplate(t("Using {name}."), { name: automatic.displayName })}`;
  } else if (selection.mode === "service") {
    const service = view.services.find(
      (candidate) =>
        candidate.id === selection.serviceId &&
        candidate.pluginId === selection.pluginId,
    );
    current =
      service === undefined
        ? ` ${fillTemplate(t("The {plugin} plugin is not loaded."), { plugin: selection.pluginId })}`
        : service.status.ready
          ? ""
          : ` ${service.status.message}`;
  }
  const test =
    testResult === undefined
      ? ""
      : testResult.ok
        ? ` ${fillTemplate(t("Test: “{text}” from {name} in {duration} ms."), { text: testResult.text, name: testResult.displayName, duration: testResult.durationMs })}`
        : ` ${fillTemplate(t("Test failed: {message}"), { message: testResult.message })}`;
  return `${t(row.hint)}${current}${test}`;
}

const THREAD_TITLE_INSTRUCTIONS_LABEL = "Thread title rules";
const THREAD_TITLE_INSTRUCTIONS_PLACEHOLDER =
  "<project> · <task in 2–5 words>, in Russian. Use the topic instead of the project outside a repository.";

function ThreadTitleInstructionsSetting(props: TextSettingProps) {
  const t = useSettingsTranslate();
  const { draft, setDraft, reset, onBlur, error, errorId } =
    useTextSettingDraft(props);
  const valid = threadTitleInstructionsSchema.safeParse(draft).success;

  return (
    <SettingsWithControl
      label={THREAD_TITLE_INSTRUCTIONS_LABEL}
      description={
        valid ? (
          settingDescriptions["Thread title rules"]
        ) : (
          <span className="text-destructive-text" role="alert">
            {t("Use at most 2000 characters.")}
          </span>
        )
      }
      controlPlacement="below"
    >
      <Textarea
        value={draft}
        aria-label={t(THREAD_TITLE_INSTRUCTIONS_LABEL)}
        aria-describedby={valid ? errorId : undefined}
        aria-invalid={!valid}
        disabled={props.disabled}
        placeholder={t(THREAD_TITLE_INSTRUCTIONS_PLACEHOLDER)}
        rows={3}
        className="text-xs"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={valid ? onBlur : undefined}
        onKeyDown={(event) => {
          if (isNonImeKey(event, "Escape")) {
            event.preventDefault();
            reset();
          }
        }}
      />
      {valid && error}
    </SettingsWithControl>
  );
}

interface AiServicesSettingsSectionProps {
  threadTitleInstructions: string;
  threadTitleInstructionsDisabled: boolean;
  onThreadTitleInstructionsChange: (
    instructions: string,
  ) => Promise<void> | void;
}

export function AiServicesSettingsSection({
  threadTitleInstructions,
  threadTitleInstructionsDisabled,
  onThreadTitleInstructionsChange,
}: AiServicesSettingsSectionProps) {
  const t = useSettingsTranslate();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const aiServicesQuery = useSystemAiServices();
  const [testResults, setTestResults] = useState<
    Partial<Record<AiTextTask, AiTaskTestResult>>
  >({});
  const select = useMutation({
    meta: { showErrorToast: false },
    mutationFn: (request: SetAiServiceSelectionRequest) =>
      sdk.system.setAiServiceSelection(request),
    onSuccess: (view) => {
      writeCachedAiServices(queryClient, view);
    },
    onError: (error) => {
      appToast.error(t("Changing the AI service failed"), {
        description: error instanceof Error ? error.message : undefined,
      });
    },
  });
  const test = useMutation({
    meta: { showErrorToast: false },
    mutationFn: (task: AiTextTask) => sdk.system.testAiService({ task }),
    onSuccess: (result, task) => {
      setTestResults((current) => ({ ...current, [task]: result }));
    },
    onError: (error, task) => {
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : t("The request failed");
      setTestResults((current) => ({
        ...current,
        [task]: { ok: false, message },
      }));
    },
  });

  const view = aiServicesQuery.data;
  return (
    <SettingsSection
      title="AI services"
      description="Choose services for thread titles, commit messages, voice input, and history search. Automatic chooses from the available services. A service you choose stays selected."
    >
      <div className="space-y-5">
        {AI_TASK_ROWS.map((row) => {
          if (view === undefined) {
            return (
              <ChoiceDropdownSetting
                key={row.task}
                label={row.label}
                description={row.hint}
                triggerAriaLabel={row.label}
                options={[]}
                selected={{ key: AUTOMATIC_KEY, title: "Loading" }}
                onSelect={() => undefined}
                disabled
              />
            );
          }
          const options = aiTaskOptions(view, row, t);
          const key = selectionKey(view.selections[row.task]);
          const selected = options.find((option) => option.key === key) ?? {
            key,
            title: "Unavailable plugin",
          };
          const testTask = row.testTask;
          return (
            <ChoiceDropdownSetting
              key={row.task}
              label={row.label}
              description={rowDescription(
                view,
                row,
                testTask === null ? undefined : testResults[testTask],
                t,
              )}
              triggerAriaLabel={row.label}
              options={options}
              selected={selected}
              disabled={select.isPending}
              onSelect={(nextKey) => {
                const selection = selectionFromKey(view, nextKey);
                if (selection === null) return;
                setTestResults((current) => {
                  if (testTask === null) return current;
                  const rest = { ...current };
                  delete rest[testTask];
                  return rest;
                });
                select.mutate({ task: row.task, selection });
              }}
            >
              {testTask === null ? null : (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={fillTemplate(t("Test {task}"), {
                    task:
                      language === "ru"
                        ? t(row.label)
                        : row.label.toLowerCase(),
                  })}
                  disabled={test.isPending}
                  onClick={() => test.mutate(testTask)}
                >
                  {t(
                    test.isPending && test.variables === testTask
                      ? "Testing…"
                      : "Test",
                  )}
                </Button>
              )}
            </ChoiceDropdownSetting>
          );
        })}
        <ThreadTitleInstructionsSetting
          value={threadTitleInstructions}
          disabled={threadTitleInstructionsDisabled}
          onChange={onThreadTitleInstructionsChange}
        />
      </div>
    </SettingsSection>
  );
}
