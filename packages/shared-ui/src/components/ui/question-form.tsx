import type {
  Question,
  QuestionOption,
  QuestionAnswer,
} from "./question-form-state";
import {
  useQuestionFormHost,
  type QuestionFormAction,
  type QuestionFormHost,
  type QuestionShortcut,
} from "./question-form-host";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Icon } from "./icon";
import { CONTROL_HOVER_TRANSITION } from "./motion";
import { OverflowFade } from "./overflow-fade";
import { RadioGroup, RadioGroupItem } from "./radio-group";
import { VoiceInputTextarea } from "./voice-input-textarea";
import { usePointerCoarse } from "./hooks/use-pointer-coarse";
import { observeSharedResize } from "../../lib/shared-resize-observer";
import { cn } from "../../lib/utils";
import {
  answerStateFor,
  buildQuestionAnswers,
  questionFormProgress,
  resolveQuestionShortcutChoice,
  type QuestionAnswerState,
} from "./question-form-state";
import { useQuestionFormDraft } from "./question-form-draft";
import { isNonImeKey } from "../../lib/ime-keyboard";

const FREE_TEXT_MIN_HEIGHT = 84;
const FREE_TEXT_MAX_HEIGHT = 158;
const PREVIEW_MAX_HEIGHT = 220;
const TAB_EDGE_EPSILON_PX = 1;
const TAB_FADE_WIDTH_PX = 24;

interface QuestionOptionRowProps {
  checked: boolean;
  density: QuestionFormHost["density"];
  disabled: boolean;
  label: string;
  description?: string;
  multiSelect: boolean;
  onCheckedChange: () => void;
  onClick?: () => void;
  onEnter: () => void;
  shortcut?: QuestionShortcut;
  value: string;
}

function autoGrowTextarea(
  element: HTMLTextAreaElement,
  minHeight: number,
  maxHeight: number,
): void {
  element.style.height = "auto";
  element.style.height = `${Math.min(
    Math.max(element.scrollHeight, minHeight),
    maxHeight,
  )}px`;
}

function useAutoGrow(
  ref: RefObject<HTMLTextAreaElement | null>,
  { minHeight, maxHeight }: { minHeight: number; maxHeight: number },
) {
  return useCallback(
    (textarea?: HTMLTextAreaElement | null) => {
      const element = textarea ?? ref.current;
      if (!element) return;
      autoGrowTextarea(element, minHeight, maxHeight);
    },
    [maxHeight, minHeight, ref],
  );
}

function forwardModifiedEnter(event: KeyboardEvent<HTMLButtonElement>): void {
  event.stopPropagation();
  event.currentTarget.closest("[data-question-form]")?.dispatchEvent(
    new window.KeyboardEvent(event.type, {
      bubbles: true,
      cancelable: true,
      key: event.key,
      code: event.code,
      repeat: event.repeat,
      shiftKey: event.shiftKey,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
    }),
  );
}

function QuestionOptionRow({
  checked,
  density,
  disabled,
  label,
  description,
  multiSelect,
  onCheckedChange,
  onClick,
  onEnter,
  shortcut,
  value,
}: QuestionOptionRowProps) {
  const labelId = useId();
  const descriptionId = useId();
  const controlProps = {
    "aria-labelledby": labelId,
    "aria-describedby": description ? descriptionId : undefined,
    "aria-keyshortcuts": shortcut?.ariaKeyshortcuts,
    className: "shrink-0 focus-visible:ring-0",
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>): void => {
      if (!isNonImeKey(event, "Enter")) return;
      if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) {
        forwardModifiedEnter(event);
        return;
      }
      event.preventDefault();
      if (!event.repeat) onEnter();
    },
  };
  return (
    <label
      onClick={onClick}
      className={cn(
        "flex w-full items-start gap-2.5 rounded-md px-2.5 py-1.5 text-left motion-reduce:transition-none has-[:focus-visible]:ring-1 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-ring",
        CONTROL_HOVER_TRANSITION,
        disabled ? "cursor-not-allowed" : "cursor-pointer",
        checked
          ? "bg-surface-selected"
          : disabled
            ? undefined
            : "hover:bg-state-hover",
      )}
    >
      {multiSelect ? (
        <Checkbox
          {...controlProps}
          checked={checked}
          onCheckedChange={onCheckedChange}
        />
      ) : (
        <RadioGroupItem {...controlProps} value={value} />
      )}
      {density === "compact" ? (
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
          <span
            id={labelId}
            className="min-w-0 break-words text-xs text-foreground"
          >
            {label}
          </span>
          {description ? (
            <span
              id={descriptionId}
              title={description}
              className="min-w-0 grow basis-24 truncate text-xs text-muted-foreground"
            >
              {description}
            </span>
          ) : null}
        </span>
      ) : (
        <span className="min-w-0 flex-1">
          <span id={labelId} className="block text-xs text-foreground">
            {label}
          </span>
          {description ? (
            <span
              id={descriptionId}
              className="mt-0.5 block text-xs leading-snug text-muted-foreground"
            >
              {description}
            </span>
          ) : null}
        </span>
      )}
      {shortcut ? (
        <kbd
          aria-hidden="true"
          className="shrink-0 text-xs font-normal text-subtle-foreground"
        >
          {shortcut.label}
        </kbd>
      ) : null}
    </label>
  );
}

function QuestionOptionPreview({ preview }: { preview: string }) {
  return (
    <pre
      className="mx-2.5 mb-1 mt-1 overflow-auto overscroll-contain whitespace-pre-wrap wrap-anywhere rounded-md bg-surface-raised px-2.5 py-2 font-mono text-xs leading-relaxed text-foreground"
      style={{ maxHeight: `${PREVIEW_MAX_HEIGHT}px` }}
    >
      {preview}
    </pre>
  );
}

interface QuestionTabsProps {
  disabled: boolean;
  currentIndex: number;
  progress: ReturnType<typeof questionFormProgress>;
  ru: boolean;
  onSelect: (index: number) => void;
  questions: readonly Question[];
}

interface TabOverflow {
  start: boolean;
  end: boolean;
}

function readTabOverflow(viewport: HTMLElement): TabOverflow {
  const maxScrollLeft = viewport.scrollWidth - viewport.clientWidth;
  return {
    start: viewport.scrollLeft > TAB_EDGE_EPSILON_PX,
    end: viewport.scrollLeft < maxScrollLeft - TAB_EDGE_EPSILON_PX,
  };
}

function QuestionTabs({
  disabled,
  currentIndex,
  progress,
  ru,
  onSelect,
  questions,
}: QuestionTabsProps) {
  const answeredLabel = ru
    ? `Отвечено ${progress.answeredCount} из ${questions.length}`
    : `Answered ${progress.answeredCount} of ${questions.length}`;
  const statusLabels = ru
    ? {
        answered: "Есть ответ",
        required: "Нужен ответ",
        optional: "Необязательно",
      }
    : { answered: "Answered", required: "Required", optional: "Optional" };
  const viewportRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [overflow, setOverflow] = useState<TabOverflow>({
    start: false,
    end: false,
  });

  const applyOverflow = useCallback((next: TabOverflow) => {
    setOverflow((previous) =>
      previous.start === next.start && previous.end === next.end
        ? previous
        : next,
    );
  }, []);

  const measure = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    applyOverflow(readTabOverflow(viewport));
  }, [applyOverflow]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") return;
    return observeSharedResize(viewport, {
      read: () => readTabOverflow(viewport),
      write: applyOverflow,
    });
  }, [applyOverflow]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const tab = tabRefs.current[currentIndex];
    if (viewport && tab) {
      const tabStart = tab.offsetLeft - TAB_FADE_WIDTH_PX;
      const tabEnd = tab.offsetLeft + tab.offsetWidth + TAB_FADE_WIDTH_PX;
      if (tabStart < viewport.scrollLeft) {
        viewport.scrollLeft = Math.max(0, tabStart);
      } else if (tabEnd > viewport.scrollLeft + viewport.clientWidth) {
        viewport.scrollLeft = tabEnd - viewport.clientWidth;
      }
    }
    measure();
  }, [currentIndex, measure, questions.length]);

  return (
    <div className="mb-2 flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5">
      <div className="relative min-w-0 flex-1">
        <OverflowFade
          placement="left"
          tone="surface-recessed"
          className={cn("z-10", overflow.start ? "opacity-100" : "opacity-0")}
        />
        <OverflowFade
          placement="right"
          tone="surface-recessed"
          className={cn("z-10", overflow.end ? "opacity-100" : "opacity-0")}
        />
        <div
          ref={viewportRef}
          onScroll={measure}
          data-question-tabs
          className="relative flex min-w-0 items-center gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {questions.map((question, index) => {
            const answered = progress.answered[index];
            const isActive = index === currentIndex;
            return (
              <div
                key={question.id}
                ref={(element) => {
                  tabRefs.current[index] = element;
                }}
                className={cn(
                  "relative inline-flex h-7 shrink-0 items-center rounded-md motion-reduce:transition-none",
                  CONTROL_HOVER_TRANSITION,
                  isActive
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:bg-state-hover",
                )}
              >
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelect(index)}
                  aria-current={isActive ? "step" : undefined}
                  aria-pressed={isActive}
                  aria-description={
                    answered
                      ? statusLabels.answered
                      : question.required
                        ? statusLabels.required
                        : statusLabels.optional
                  }
                  title={question.prompt}
                  className="flex h-full min-w-0 items-center gap-1 rounded-md px-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <Icon
                    name={answered ? "Check" : "Circle"}
                    aria-hidden
                    className={cn(
                      "size-3.5 shrink-0",
                      answered
                        ? "text-success-foreground"
                        : question.required
                          ? "text-attention"
                          : undefined,
                    )}
                  />
                  <span
                    className="truncate text-xs"
                    style={{ maxWidth: "180px" }}
                  >
                    {question.shortLabel}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
      <span
        role="status"
        className="flex shrink-0 flex-col items-end text-xs tabular-nums text-muted-foreground"
      >
        <span className="font-medium text-foreground">
          {ru
            ? `Вопрос ${currentIndex + 1} из ${questions.length}`
            : `Question ${currentIndex + 1} of ${questions.length}`}
        </span>
        <span>{answeredLabel}</span>
      </span>
      <div
        role="progressbar"
        aria-label={ru ? "Ответы" : "Answers"}
        aria-valuetext={answeredLabel}
        aria-valuenow={progress.answeredCount}
        aria-valuemax={questions.length}
        aria-valuemin={0}
        className="flex h-1 basis-full gap-1"
      >
        {questions.map((question, index) => (
          <span
            key={question.id}
            className={cn(
              "flex-1 overflow-hidden rounded-full motion-safe:transition-colors",
              index === currentIndex ? "bg-foreground/30" : "bg-border",
            )}
          >
            <span
              className={cn(
                "block size-full origin-left bg-success motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out",
                !progress.answered[index] && "scale-x-0",
              )}
            />
          </span>
        ))}
      </div>
    </div>
  );
}

interface QuestionInputBlockProps {
  ru: boolean;
  density: QuestionFormHost["density"];
  showPrompt: boolean;
  disabled: boolean;
  question: Question;
  state: QuestionAnswerState;
  focusFreeText: boolean;
  onToggleOption: (optionValue: string) => void;
  onSelectOther: (byArrowKey: boolean) => void;
  onContinue: () => void;
  onFreeTextChange: (value: string) => void;
  onVoiceInputActiveChange: (active: boolean) => void;
  shortcuts: ReadonlyMap<string, QuestionShortcut>;
}

function QuestionInputBlock({
  ru,
  density,
  showPrompt,
  disabled,
  question,
  state,
  focusFreeText,
  onToggleOption,
  onSelectOther,
  onContinue,
  onFreeTextChange,
  onVoiceInputActiveChange,
  shortcuts,
}: QuestionInputBlockProps) {
  const legendId = useId();
  const freeTextRef = useRef<HTMLTextAreaElement>(null);
  const arrowKeyRef = useRef(false);
  const isPointerCoarse = usePointerCoarse();
  const resizeFreeTextArea = useAutoGrow(freeTextRef, {
    minHeight: FREE_TEXT_MIN_HEIGHT,
    maxHeight: FREE_TEXT_MAX_HEIGHT,
  });
  const options = question.options;
  const otherValue = String(options.length);
  const singleSelect = !question.multiSelect && options.length > 0;
  const hasFreeTextOnly = state.otherSelected && state.selected.length === 0;
  const hasChoice = state.otherSelected || state.selected.length > 0;
  const freeTextLabel = ru
    ? `Ответ на вопрос «${question.shortLabel}»`
    : `${question.shortLabel} answer`;

  useLayoutEffect(() => {
    if (!state.otherSelected) return;
    resizeFreeTextArea();
  }, [question.id, resizeFreeTextArea, state.otherSelected, state.otherText]);

  const handleFreeTextKeyDown = (
    event: KeyboardEvent<HTMLTextAreaElement>,
  ): void => {
    if (
      isPointerCoarse ||
      !isNonImeKey(event, "Enter") ||
      event.shiftKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    if (!event.repeat) onContinue();
  };

  const selectOther = (): void => onSelectOther(arrowKeyRef.current);
  const handleEnter = (select: () => void): void => {
    if (hasChoice) onContinue();
    else select();
  };
  const selectedIndex = options.findIndex((option) =>
    state.selected.includes(option.value),
  );
  const optionsClassName = cn(
    "space-y-0.5",
    showPrompt || !question.required ? "mt-1" : undefined,
  );
  const optionRows = (
    <>
      {options.map((option: QuestionOption, index) => {
        const checked = state.selected.includes(option.value);
        const select = (): void => onToggleOption(option.value);
        return (
          <div key={option.value}>
            <QuestionOptionRow
              checked={checked}
              density={density}
              disabled={disabled}
              label={option.label}
              description={option.description}
              multiSelect={question.multiSelect}
              onCheckedChange={select}
              onEnter={() => handleEnter(select)}
              shortcut={shortcuts.get(String(index))}
              value={String(index)}
            />
            {checked && option.preview ? (
              <QuestionOptionPreview preview={option.preview} />
            ) : null}
          </div>
        );
      })}
      {question.allowFreeText && options.length > 0 ? (
        <QuestionOptionRow
          checked={state.otherSelected}
          density={density}
          disabled={disabled}
          label={ru ? "Другой ответ…" : "Other…"}
          multiSelect={question.multiSelect}
          onCheckedChange={selectOther}
          onClick={() => {
            if (singleSelect && !arrowKeyRef.current && !isPointerCoarse)
              freeTextRef.current?.focus();
          }}
          onEnter={() => {
            if (hasFreeTextOnly && !state.otherText.trim())
              freeTextRef.current?.focus();
            else handleEnter(selectOther);
          }}
          shortcut={shortcuts.get(otherValue)}
          value={otherValue}
        />
      ) : null}
    </>
  );

  return (
    <fieldset
      disabled={disabled}
      role={singleSelect ? "presentation" : undefined}
      className="min-w-0"
    >
      <legend id={legendId} className="sr-only">
        {question.prompt}
      </legend>
      {showPrompt && question.prompt ? (
        <div className="text-xs font-medium text-foreground">
          {question.prompt}
        </div>
      ) : null}
      {question.required ? null : (
        <div className="text-xs text-muted-foreground">
          {ru ? "Необязательно" : "Optional"}
        </div>
      )}
      {singleSelect ? (
        <RadioGroup
          aria-labelledby={legendId}
          className={cn("block", optionsClassName)}
          disabled={disabled}
          onKeyDownCapture={(event) => {
            arrowKeyRef.current = event.key.startsWith("Arrow");
          }}
          onPointerDownCapture={() => {
            arrowKeyRef.current = false;
          }}
          onFocus={({ target }) => {
            if (
              arrowKeyRef.current &&
              target.getAttribute("aria-checked") === "false"
            )
              target.click();
          }}
          onValueChange={(value) => {
            const option = options[Number(value)];
            if (option) onToggleOption(option.value);
            else selectOther();
          }}
          required={question.required}
          value={
            state.otherSelected
              ? otherValue
              : selectedIndex >= 0
                ? String(selectedIndex)
                : null
          }
        >
          {optionRows}
        </RadioGroup>
      ) : (
        <div className={optionsClassName}>{optionRows}</div>
      )}
      {state.otherSelected ? (
        <VoiceInputTextarea
          ref={freeTextRef}
          aria-label={freeTextLabel}
          value={state.otherText}
          rows={1}
          autoFocus={focusFreeText && !isPointerCoarse}
          autoComplete="off"
          onValueChange={onFreeTextChange}
          onVoiceInputActiveChange={onVoiceInputActiveChange}
          onKeyDown={handleFreeTextKeyDown}
          placeholder={ru ? "Введи свой ответ…" : "Type your own answer…"}
          className="mt-2 block w-full resize-none overflow-y-auto rounded-md border border-border bg-surface-raised px-3 py-2 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus-visible:border-ring/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring/40"
          style={{
            minHeight: `${FREE_TEXT_MIN_HEIGHT}px`,
            maxHeight: `${FREE_TEXT_MAX_HEIGHT}px`,
          }}
        />
      ) : null}
    </fieldset>
  );
}

export interface QuestionFormProps {
  draftKey?: string;
  questions: readonly Question[];
  disabled: boolean;
  cancelDisabled: boolean;
  onSubmit: (answers: Record<string, QuestionAnswer>) => void | Promise<void>;
  onCancel: () => void | Promise<void>;
}

export function QuestionForm({
  draftKey,
  questions,
  disabled: inputDisabled,
  cancelDisabled,
  onSubmit,
  onCancel,
}: QuestionFormProps) {
  const { formState, setFormState, currentIndex, setCurrentIndex, clearDraft } =
    useQuestionFormDraft(draftKey, questions);
  const [settledAction, setSettledAction] = useState<
    "submit" | "cancel" | null
  >(null);
  const disabled = inputDisabled || settledAction !== null;
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [focusFreeText, setFocusFreeText] = useState(true);
  const [direction, setDirection] = useState<"forward" | "backward" | null>(
    null,
  );
  const formRef = useRef<HTMLDivElement>(null);
  const {
    language,
    density,
    promptShownAbove,
    closeInline,
    shortcuts,
    actionShortcuts,
    registerChoiceHandler,
    registerActionHandler,
  } = useQuestionFormHost();

  const ru = language === "ru";
  const totalQuestions = questions.length;
  const currentQuestion = questions[currentIndex] ?? null;
  const isFirst = currentIndex === 0;
  const isLast = currentIndex === totalQuestions - 1;
  const progress = useMemo(
    () => questionFormProgress(questions, formState),
    [formState, questions],
  );
  const { canSubmit, firstMissing } = progress;
  const showSubmit = isLast || reviewing;
  const showJump =
    firstMissing >= 0 &&
    firstMissing !== currentIndex &&
    (firstMissing < currentIndex || reviewing);
  const navigationDisabled = disabled || voiceBusy;
  const cancelBlocked =
    closeInline === null && (cancelDisabled || settledAction !== null);

  const updateQuestionState = useCallback(
    (
      question: Question,
      update: (state: QuestionAnswerState) => QuestionAnswerState,
    ): void => {
      setFormState((current) => ({
        ...current,
        [question.id]: update(answerStateFor(current, question)),
      }));
    },
    [setFormState],
  );

  const handleToggleOption = useCallback(
    (question: Question, optionValue: string): void => {
      setFocusFreeText(true);
      updateQuestionState(question, (state) => {
        if (question.multiSelect) {
          const selected = state.selected.includes(optionValue)
            ? state.selected.filter((value) => value !== optionValue)
            : [...state.selected, optionValue];
          return { ...state, selected };
        }
        return { ...state, selected: [optionValue], otherSelected: false };
      });
    },
    [updateQuestionState],
  );

  const handleSelectOther = useCallback(
    (question: Question, byArrowKey = false): void => {
      setFocusFreeText(!byArrowKey);
      updateQuestionState(question, (state) =>
        question.multiSelect
          ? { ...state, otherSelected: !state.otherSelected }
          : { ...state, selected: [], otherSelected: true },
      );
    },
    [updateQuestionState],
  );

  const handleFreeTextChange = (question: Question, value: string): void => {
    updateQuestionState(question, (state) => ({ ...state, otherText: value }));
  };

  const submitAnswer = async (): Promise<void> => {
    if (disabled || voiceBusy || !canSubmit) return;
    try {
      await onSubmit(buildQuestionAnswers(questions, formState));
      setSettledAction("submit");
      clearDraft();
    } catch {}
  };

  const navigate = (index: number, review = false): void => {
    if (navigationDisabled) return;
    if (index !== currentIndex) {
      setDirection(index > currentIndex ? "forward" : "backward");
    }
    setReviewing(review);
    setFocusFreeText(true);
    setCurrentIndex(index);
    if (review) formRef.current?.focus();
  };

  const handleAdvance = (): void => {
    if (navigationDisabled) return;
    if (showSubmit) {
      void submitAnswer();
      return;
    }
    navigate(currentIndex + 1);
  };

  const handleBack = (): void => {
    navigate(Math.max(currentIndex - 1, 0));
  };

  const handleCancel = async (): Promise<void> => {
    if (closeInline) {
      closeInline();
      return;
    }
    try {
      await onCancel();
      setSettledAction("cancel");
      clearDraft();
    } catch {}
  };

  const runAction = (action: QuestionFormAction): boolean => {
    if (action === "cancel") {
      if (cancelBlocked) return false;
      void handleCancel();
      return true;
    }
    if (navigationDisabled) return false;
    if (action === "submit") {
      if (showSubmit && !canSubmit) return false;
      handleAdvance();
    } else if (action === "previous") {
      if (isFirst) return false;
      handleBack();
    } else {
      if (isLast) return false;
      navigate(currentIndex + 1);
    }
    formRef.current?.focus();
    return true;
  };
  const runActionRef = useRef(runAction);
  useLayoutEffect(() => {
    runActionRef.current = runAction;
  });

  useEffect(
    () => registerActionHandler((action) => runActionRef.current(action)),
    [registerActionHandler],
  );

  useEffect(() => {
    if (disabled || voiceBusy || currentQuestion === null) return;
    return registerChoiceHandler((index) => {
      const choice = resolveQuestionShortcutChoice(currentQuestion, index);
      if (!choice) return false;
      if (choice.kind === "option") {
        handleToggleOption(currentQuestion, choice.value);
        formRef.current?.focus();
      } else {
        handleSelectOther(currentQuestion);
        if (!currentQuestion.multiSelect)
          formRef.current?.querySelector("textarea")?.focus();
      }
      return true;
    });
  }, [
    disabled,
    voiceBusy,
    currentQuestion,
    registerChoiceHandler,
    handleToggleOption,
    handleSelectOther,
  ]);

  if (!currentQuestion) return null;

  const currentState = answerStateFor(formState, currentQuestion);
  const compactButtonClass = density === "compact" ? "font-normal" : undefined;
  const submitLabel = ru
    ? density === "compact"
      ? "Отправить"
      : "Отправить ответ"
    : density === "compact"
      ? "Submit"
      : "Submit answer";

  return (
    <div
      ref={formRef}
      tabIndex={-1}
      data-question-form
      onKeyDown={(event) => {
        if (
          event.target !== event.currentTarget ||
          event.defaultPrevented ||
          !isNonImeKey(event, "Enter") ||
          event.shiftKey ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          disabled
        )
          return;
        event.preventDefault();
        if (!event.repeat) handleAdvance();
      }}
      className="-m-1 flex min-h-0 flex-col overflow-x-clip rounded-md p-1 text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {totalQuestions > 1 ? (
        <QuestionTabs
          disabled={navigationDisabled}
          currentIndex={currentIndex}
          progress={progress}
          ru={ru}
          onSelect={navigate}
          questions={questions}
        />
      ) : null}
      <div
        key={currentQuestion.id}
        className={cn(
          direction &&
            "motion-safe:animate-in motion-safe:fade-in-25 motion-safe:duration-200 motion-safe:ease-out",
          direction === "forward" && "motion-safe:slide-in-from-right-4",
          direction === "backward" && "motion-safe:slide-in-from-left-4",
        )}
      >
        <QuestionInputBlock
          ru={ru}
          density={density}
          showPrompt={
            density !== "compact" ||
            totalQuestions > 1 ||
            currentQuestion.prompt !== promptShownAbove
          }
          disabled={disabled}
          question={currentQuestion}
          state={currentState}
          focusFreeText={focusFreeText}
          onToggleOption={(optionValue) =>
            handleToggleOption(currentQuestion, optionValue)
          }
          onSelectOther={(byArrowKey) =>
            handleSelectOther(currentQuestion, byArrowKey)
          }
          onContinue={() => runAction("submit")}
          onFreeTextChange={(value) =>
            handleFreeTextChange(currentQuestion, value)
          }
          onVoiceInputActiveChange={setVoiceBusy}
          shortcuts={shortcuts}
        />
      </div>
      <div
        className={cn(
          "flex shrink-0 flex-wrap items-center gap-2",
          density === "compact" ? "mt-1.5" : "mt-3",
        )}
      >
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className={compactButtonClass}
          aria-keyshortcuts={actionShortcuts.get("cancel")?.ariaKeyshortcuts}
          disabled={cancelBlocked}
          onClick={() => void handleCancel()}
        >
          {ru ? "Отмена" : "Cancel"}
        </Button>
        {showJump ? (
          <Button
            type="button"
            size="sm"
            variant="link"
            className="px-1"
            disabled={navigationDisabled}
            onClick={() => navigate(firstMissing, true)}
          >
            {ru
              ? `К вопросу № ${firstMissing + 1}`
              : `Go to question ${firstMissing + 1}`}
          </Button>
        ) : null}
        {totalQuestions > 1 && firstMissing === currentIndex ? (
          <span>{ru ? "Обязательный вопрос" : "Required question"}</span>
        ) : null}
        {totalQuestions > 1 && progress.answeredCount === totalQuestions ? (
          <span>{ru ? "Всё заполнено" : "All answered"}</span>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {!isFirst ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={compactButtonClass}
              aria-keyshortcuts={
                actionShortcuts.get("previous")?.ariaKeyshortcuts
              }
              disabled={navigationDisabled}
              onClick={handleBack}
            >
              {ru ? "Назад" : "Back"}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            className={compactButtonClass}
            aria-keyshortcuts={actionShortcuts.get("submit")?.ariaKeyshortcuts}
            disabled={navigationDisabled || (showSubmit && !canSubmit)}
            onClick={handleAdvance}
          >
            {inputDisabled || settledAction === "submit" ? (
              <Icon
                name="Spinner"
                className="size-3 motion-safe:animate-spin"
              />
            ) : null}
            {showSubmit ? submitLabel : ru ? "Далее" : "Next"}
          </Button>
        </div>
      </div>
    </div>
  );
}
