import { QuestionForm } from "@pult/shared-ui/question-form";
import type { Question } from "@pult/shared-ui/question-form-state";
import type { QuestionFormHost } from "@pult/shared-ui/question-form-host";
import { AppCommandProvider } from "@/components/commands/AppCommandProvider";
import { StoryCard, StoryRow } from "../../../../.ladle/story-card";
import { ThreadQuestionFormHost } from "./ThreadQuestionFormHost";

export default { title: "thread/Question form" };

const single: Question = {
  id: "storage",
  prompt: "Which storage should the draft service use?",
  shortLabel: "Storage",
  multiSelect: false,
  allowFreeText: true,
  required: true,
  options: [
    {
      value: "file",
      label: "Local file",
      description: "No setup. One process writes at a time.",
      preview: "drafts/\n  thread-1.json\n  thread-2.json",
    },
    {
      value: "database",
      label: "Embedded database",
      description:
        "Handles parallel writes and keeps an index, so a search over a long history stays fast.",
      preview: "CREATE TABLE drafts (\n  id TEXT PRIMARY KEY,\n  body TEXT\n);",
    },
    { value: "memory", label: "Memory only" },
  ],
};

const multi: Question = {
  id: "checks",
  prompt: "Which checks should run before each commit?",
  shortLabel: "Checks",
  multiSelect: true,
  allowFreeText: true,
  required: true,
  options: [
    { value: "types", label: "Types", description: "About ten seconds." },
    { value: "lint", label: "Lint" },
    { value: "tests", label: "Tests", description: "Only changed packages." },
  ],
};

function QuestionRow({
  label,
  hint,
  questions,
  density = "default",
  disabled = false,
}: {
  label: string;
  hint: string;
  questions: readonly Question[];
  density?: QuestionFormHost["density"];
  disabled?: boolean;
}) {
  return (
    <StoryRow
      label={label}
      hint={hint}
      className="max-md:grid-cols-1 max-md:gap-y-3"
    >
      <div className="w-full max-w-xl" data-question-story={label}>
        <ThreadQuestionFormHost
          density={density}
          promptShownAbove={null}
          closeInline={null}
        >
          <QuestionForm
            questions={questions}
            disabled={disabled}
            cancelDisabled={disabled}
            onSubmit={() => {}}
            onCancel={() => {}}
          />
        </ThreadQuestionFormHost>
      </div>
    </StoryRow>
  );
}

export function AnswerOptions() {
  return (
    <AppCommandProvider>
      <StoryCard>
        <QuestionRow
          label="Single answer"
          hint="Tab enters the group once; arrows change the answer"
          questions={[single, multi]}
        />
        <QuestionRow
          label="Several answers"
          hint="Each option is its own Tab stop; Space toggles it"
          questions={[multi]}
        />
        <QuestionRow
          label="Compact density"
          hint="Same controls inside a banner"
          questions={[single]}
          density="compact"
        />
        <QuestionRow
          label="Disabled"
          hint="The answer is being sent"
          questions={[single]}
          disabled
        />
      </StoryCard>
    </AppCommandProvider>
  );
}
