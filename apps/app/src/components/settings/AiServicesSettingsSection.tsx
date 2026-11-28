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
import {
  ChoiceDropdownSetting,
  type ChoiceDropdownOption,
} from "./ChoiceDropdownSetting";

type AiTaskTestResult = TestAiServiceResponse | { ok: false; message: string };

const AUTOMATIC_KEY = "automatic";
const OFF_KEY = "off";

interface AiTaskRow {
  task: AiTask;
  label: string;
  hint: string;
  offDescription: string;
  testTask: AiTextTask | null;
}

const AI_TASK_ROWS: readonly AiTaskRow[] = [
  {
    task: "thread-title",
    label: "Thread titles",
    hint: "Branch names follow the title.",
    offDescription: "Titles use the start of the prompt.",
    testTask: "thread-title",
  },
  {
    task: "commit-message",
    label: "Commit messages",
    hint: "Written when you use the Commit action.",
    offDescription: "Commits say “pult: automated commit”.",
    testTask: "commit-message",
  },
  {
    task: "voice",
    label: "Voice input",
    hint: "Transcribes the microphone in the composer.",
    offDescription: "Hides the microphone.",
    testTask: null,
  },
];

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

function serviceDescription(service: SystemAiService): string {
  return service.status.ready
    ? `From the ${service.pluginId} plugin.`
    : service.status.message;
}

export function aiTaskOptions(
  view: SystemAiServicesResponse,
  row: AiTaskRow,
): ChoiceDropdownOption[] {
  const automatic = automaticServiceFor(view, row.task);
  return [
    {
      key: AUTOMATIC_KEY,
      title: "Automatic",
      description:
        automatic === null
          ? "No service is available right now."
          : `Currently using ${automatic.displayName}.`,
    },
    ...view.services
      .filter((service) => service.tasks.includes(row.task))
      .map((service) => ({
        key: serviceKey(service),
        title: service.displayName,
        description: serviceDescription(service),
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
): string {
  const selection = view.selections[row.task];
  let current = "";
  if (selection.mode === "automatic") {
    const automatic = automaticServiceFor(view, row.task);
    current =
      automatic === null
        ? " Pult is using its default behavior because no service is available."
        : ` Using ${automatic.displayName}.`;
  } else if (selection.mode === "service") {
    const service = view.services.find(
      (candidate) =>
        candidate.id === selection.serviceId &&
        candidate.pluginId === selection.pluginId,
    );
    current =
      service === undefined
        ? ` The ${selection.pluginId} plugin is not loaded.`
        : service.status.ready
          ? ""
          : ` ${service.status.message}`;
  }
  const test =
    testResult === undefined
      ? ""
      : testResult.ok
        ? ` Test: “${testResult.text}” from ${testResult.displayName} in ${testResult.durationMs} ms.`
        : ` Test failed: ${testResult.message}`;
  return `${row.hint}${current}${test}`;
}

const THREAD_TITLE_INSTRUCTIONS_LABEL = "Thread title rules";
const THREAD_TITLE_INSTRUCTIONS_PLACEHOLDER =
  "<project> · <task in 2–5 words>, in Russian. Use the topic instead of the project outside a repository.";

interface ThreadTitleInstructionsSettingProps {
  disabled: boolean;
  onChange: (instructions: string) => Promise<void> | void;
  value: string;
}

function ThreadTitleInstructionsSetting({
  disabled,
  onChange,
  value,
}: ThreadTitleInstructionsSettingProps) {
  const [draft, setDraft] = useState(value);
  const [committedValue, setCommittedValue] = useState(value);
  if (value !== committedValue) {
    setCommittedValue(value);
    setDraft(value);
  }

  const valid = threadTitleInstructionsSchema.safeParse(draft).success;
  const commit = () => {
    if (!valid) return;
    if (draft !== value) {
      void Promise.resolve(onChange(draft)).catch(() => setDraft(value));
    }
  };

  return (
    <SettingsWithControl
      label={THREAD_TITLE_INSTRUCTIONS_LABEL}
      description={
        valid ? (
          "How the title service should name threads: format, length, language. Leave empty for the default style."
        ) : (
          <span className="text-destructive" role="alert">
            Keep the rules under 2000 characters.
          </span>
        )
      }
      controlPlacement="below"
    >
      <Textarea
        value={draft}
        aria-label={THREAD_TITLE_INSTRUCTIONS_LABEL}
        aria-invalid={!valid}
        disabled={disabled}
        placeholder={THREAD_TITLE_INSTRUCTIONS_PLACEHOLDER}
        rows={3}
        className="text-xs"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (isNonImeKey(event, "Escape")) {
            event.preventDefault();
            setDraft(value);
          }
        }}
      />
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
      appToast.error("Changing the AI service failed", {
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
          : "The request failed";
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
      description="Choose services for thread titles, commit messages, and voice input. Automatic chooses from the available services. A service you choose stays selected."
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
          const options = aiTaskOptions(view, row);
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
                  aria-label={`Test ${row.label.toLowerCase()}`}
                  disabled={test.isPending}
                  onClick={() => test.mutate(testTask)}
                >
                  {test.isPending && test.variables === testTask
                    ? "Testing…"
                    : "Test"}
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
