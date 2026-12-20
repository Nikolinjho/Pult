import {
  experimental_useQuestionFormHost,
  experimental_useUiPreference,
  type ExperimentalQuestionFormAction,
  type ExperimentalQuestionFormHost,
  type ExperimentalQuestionShortcut,
} from "@pult/plugin-sdk/app";

export type QuestionFormHost = ExperimentalQuestionFormHost & {
  language: "en" | "ru";
  density: "default" | "compact";
  promptShownAbove: string | null;
  closeInline: (() => void) | null;
};
export type QuestionShortcut = ExperimentalQuestionShortcut;
export type QuestionFormAction = ExperimentalQuestionFormAction;
export function useQuestionFormHost(): QuestionFormHost {
  return {
    ...experimental_useQuestionFormHost(),
    language: experimental_useUiPreference("appearance.language"),
    density: "default",
    promptShownAbove: null,
    closeInline: null,
  };
}
