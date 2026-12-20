import { useSyncExternalStore } from "react";
import { isPromptDraftEmpty } from "@pult/client-core";
import {
  findLocalPathProjectSourceForHost,
  type Environment,
} from "@pult/domain";
import { Button } from "@pult/shared-ui/button";
import { COARSE_POINTER_PROMPT_ACTION_BUTTON_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import { usePluginCheckoutState } from "@/components/plugin/usePluginBranchPickerState";
import type { NewThreadComposerState } from "@/components/promptbox/NewThreadComposer";
import { useLanguage } from "@/lib/i18n";

const english = {
  title: "Where should we start?",
  structure: "Explain the project structure",
  plan: "Help me make a plan",
  review: "Review my task description",
};

const russian: typeof english = {
  title: "С чего начнём?",
  structure: "Объясни структуру проекта",
  plan: "Помоги составить план",
  review: "Проверь формулировку задачи",
};

interface FirstPromptSuggestionsProps {
  composer: Pick<
    NewThreadComposerState,
    | "currentProject"
    | "projectHostId"
    | "parsedEnvironment"
    | "promptDraft"
    | "focusPromptBox"
    | "isSubmitting"
    | "hasAttachmentUploads"
  >;
  environment: Environment | undefined;
}

function useHasRepository({
  composer,
  environment,
}: FirstPromptSuggestionsProps) {
  const { currentProject, projectHostId, parsedEnvironment } = composer;
  const project = currentProject?.kind === "standard" ? currentProject : null;
  const reuse = parsedEnvironment?.type === "reuse";
  const source =
    project && !reuse && !project.gitRemoteUrl && projectHostId
      ? findLocalPathProjectSourceForHost(project.sources, projectHostId)
      : undefined;
  const checkout = usePluginCheckoutState({
    projectId: source?.projectId ?? null,
    hostId: source?.hostId ?? null,
  });
  if (!project) return false;
  if (reuse) {
    return (
      environment?.id === parsedEnvironment.environmentId &&
      environment.projectId === project.id &&
      environment.status !== "destroyed" &&
      environment.isGitRepo
    );
  }
  return (
    Boolean(project.gitRemoteUrl) ||
    (source !== undefined && checkout.isGit === true)
  );
}

export function FirstPromptSuggestions(props: FirstPromptSuggestionsProps) {
  const copy = useLanguage() === "ru" ? russian : english;
  const { promptDraft, focusPromptBox, isSubmitting, hasAttachmentUploads } =
    props.composer;
  const hasRepository = useHasRepository(props);
  const empty = useSyncExternalStore(promptDraft.subscribe, () =>
    isPromptDraftEmpty(promptDraft.getCurrent()),
  );
  const suggestions = hasRepository
    ? [copy.structure, copy.plan, copy.review]
    : [copy.plan, copy.review];

  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-center text-base font-semibold">{copy.title}</h2>
      <div className="flex flex-wrap gap-2">
        {suggestions.map((text, index) => (
          <Button
            key={text}
            style={{ animationDelay: index * 65 + "ms" }}
            type="button"
            size="sm"
            variant="outline"
            className={cn(
              COARSE_POINTER_PROMPT_ACTION_BUTTON_CLASS,
              "group/suggestion min-h-fit max-w-full gap-1.5 rounded-full py-1 whitespace-normal motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-300 motion-safe:fill-mode-backwards motion-safe:transition-[translate,background-color] motion-safe:enabled:hover:-translate-y-0.5 motion-safe:active:translate-y-0.5",
            )}
            disabled={!empty || isSubmitting || hasAttachmentUploads}
            onClick={() => {
              promptDraft.seedIfEmpty({ text, mentions: [], attachments: [] });
              focusPromptBox();
            }}
          >
            <Icon
              name="Plus"
              aria-hidden
              className="text-timeline-accent motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover/suggestion:rotate-90 motion-safe:group-focus-visible/suggestion:rotate-90"
            />
            {text}
          </Button>
        ))}
      </div>
    </div>
  );
}
