// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render as renderReact,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageContext } from "@/lib/i18n";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { QuestionForm } from "@pult/shared-ui/question-form";
import type {
  Question,
  QuestionAnswer,
} from "@pult/shared-ui/question-form-state";
import { ThreadQuestionFormHost } from "./ThreadQuestionFormHost";
import { AppCommandProvider } from "@/components/commands/AppCommandProvider";
type InteractionPayload = { questions: Question[] };
type InteractionResponse = { answers: Record<string, QuestionAnswer> };

vi.mock("@/hooks/useVoiceInput", () => ({ useVoiceInput: vi.fn() }));

vi.mock(
  "@/hooks/queries/system-queries",
  () => import("@/test/question-shortcuts-system-queries-mock"),
);
vi.mock("@/lib/pult-desktop", () => ({ getPultDesktopInfo: () => null }));
const pane = vi.hoisted(() => ({ isFocused: true }));
vi.mock("@/views/thread-detail/PaneContext", () => ({
  useOptionalPaneContext: () => pane,
}));

beforeEach(() => {
  pane.isFocused = true;
  vi.mocked(useVoiceInput).mockReturnValue({
    state: "idle",
    microphoneWarning: null,
    isSupported: true,
    unsupportedReason: null,
    stream: null,
    isRecording: false,
    isProcessing: false,
    isListening: false,
    delivery: "insert",
    failedRecordings: [],
    start: vi.fn(async () => {}),
    stop: vi.fn(),
    retry: vi.fn(),
    discard: vi.fn(),
    download: vi.fn(),
    cancel: vi.fn(),
  });
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(cleanup);

const singleSelect: InteractionPayload = {
  questions: [
    {
      id: "q0",
      prompt: "Which database should we use?",
      shortLabel: "Database",
      multiSelect: false,
      allowFreeText: true,
      required: true,
      options: [
        {
          value: "q0o0",
          label: "Postgres",
          description: "Relational, needs a server.",
          preview: "CREATE TABLE users (id uuid primary key);",
        },
        {
          value: "q0o1",
          label: "SQLite",
          description: "Embedded, zero setup.",
        },
      ],
    },
  ],
};

function render(
  payload: InteractionPayload,
  handlers: {
    submit?: (value: InteractionResponse) => Promise<void>;
    cancel?: () => Promise<void>;
    draftKey?: string;
    density?: "default" | "compact";
    language?: "en" | "ru";
    disabled?: boolean;
    promptShownAbove?: string;
    closeInline?: () => void;
  } = {},
) {
  return renderReact(
    <LanguageContext.Provider value={handlers.language ?? "en"}>
      <AppCommandProvider>
        <ThreadQuestionFormHost
          density={handlers.density ?? "default"}
          promptShownAbove={handlers.promptShownAbove ?? null}
          closeInline={handlers.closeInline ?? null}
        >
          <QuestionForm
            draftKey={handlers.draftKey}
            questions={payload.questions}
            disabled={handlers.disabled ?? false}
            cancelDisabled={false}
            onSubmit={(answers) => {
              return handlers.submit?.({ answers });
            }}
            onCancel={() => {
              return handlers.cancel?.();
            }}
          />
        </ThreadQuestionFormHost>
      </AppCommandProvider>
    </LanguageContext.Provider>,
  );
}

function getButtonByText(
  slot: ReturnType<typeof render>,
  text: string,
): HTMLButtonElement {
  const button = slot.getByText(text).closest("button");
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error(`${text} is not rendered inside a button`);
  }
  return button;
}

function getOptionByText(
  slot: ReturnType<typeof render>,
  text: string,
): HTMLButtonElement {
  const option = slot
    .getByText(text)
    .closest("label")
    ?.querySelector("[role=radio], [role=checkbox]");
  if (!(option instanceof HTMLButtonElement)) {
    throw new Error(`${text} is not rendered as an answer option`);
  }
  return option;
}

function expectActiveTab(slot: ReturnType<typeof render>, label: string) {
  expect(getButtonByText(slot, label).getAttribute("aria-pressed")).toBe(
    "true",
  );
}

describe("answering a single-select question", () => {
  it("isolates interactions and ignores corrupt drafts or changed questions", () => {
    const firstKey = "thr_isolation:pint_first";
    const secondKey = "thr_isolation:pint_second";
    try {
      const first = render(singleSelect, { draftKey: firstKey });
      fireEvent.click(getOptionByText(first, "SQLite"));
      first.unmount();
      const second = render(singleSelect, { draftKey: secondKey });
      expect(
        getOptionByText(second, "SQLite").getAttribute("aria-checked"),
      ).toBe("false");
      second.unmount();
      const changed = render(
        {
          questions: [
            { ...singleSelect.questions[0]!, prompt: "A different decision" },
          ],
        },
        { draftKey: firstKey },
      );
      expect(
        getOptionByText(changed, "SQLite").getAttribute("aria-checked"),
      ).toBe("false");
      changed.unmount();
      window.localStorage.setItem(
        `pult.question-draft.v1:${firstKey}`,
        "not JSON",
      );
      const corrupt = render(singleSelect, { draftKey: firstKey });
      expect(
        getOptionByText(corrupt, "SQLite").getAttribute("aria-checked"),
      ).toBe("false");
      fireEvent.click(getOptionByText(corrupt, "SQLite"));
      corrupt.unmount();
      const repaired = render(singleSelect, { draftKey: firstKey });
      expect(
        getOptionByText(repaired, "SQLite").getAttribute("aria-checked"),
      ).toBe("true");
      repaired.unmount();
    } finally {
      window.localStorage.removeItem(`pult.question-draft.v1:${firstKey}`);
      window.localStorage.removeItem(`pult.question-draft.v1:${secondKey}`);
    }
  });

  it("preserves answers across navigation when persistent storage is full", () => {
    const storage = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("Storage is full", "QuotaExceededError");
      });
    const draftKey = "thr_quota:pint_quota";
    try {
      const slot = render(singleSelect, { draftKey });
      fireEvent.click(getOptionByText(slot, "Other…"));
      fireEvent.change(slot.getByLabelText("Database answer"), {
        target: { value: "Keep this answer" },
      });
      slot.unmount();
      const restored = render(singleSelect, { draftKey });
      expect(restored.getByLabelText("Database answer")).toHaveProperty(
        "value",
        "Keep this answer",
      );
      restored.unmount();
    } finally {
      storage.mockRestore();
      window.localStorage.removeItem(`pult.question-draft.v1:${draftKey}`);
    }
  });

  it("submits after a number shortcut followed by Enter", () => {
    const submit = vi.fn(async () => undefined);
    const slot = render(singleSelect, { submit });
    fireEvent.keyDown(document.body, { key: "2" });
    expect(getOptionByText(slot, "SQLite").getAttribute("aria-checked")).toBe(
      "true",
    );
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Enter",
    });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("does not intercept modified Enter other than the submit shortcut", () => {
    const submit = vi.fn(async () => undefined);
    render(singleSelect, { submit });
    fireEvent.keyDown(document.body, { key: "2" });
    for (const modifier of ["shiftKey", "metaKey", "altKey", "isComposing"]) {
      fireEvent.keyDown(document.activeElement!, {
        key: "Enter",
        [modifier]: true,
      });
    }
    expect(submit).not.toHaveBeenCalled();
  });

  it("submits free text with Enter like the composer, keeping Shift+Enter and IME Enter for the text (#3289)", () => {
    const submit = vi.fn(async () => undefined);
    const slot = render(singleSelect, { submit });
    fireEvent.keyDown(document.body, { key: "3" });
    const textarea = slot.getByLabelText("Database answer");
    expect(document.activeElement).toBe(textarea);
    fireEvent.change(textarea, { target: { value: "Custom" } });
    expect(fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true })).toBe(
      true,
    );
    expect(
      fireEvent.keyDown(textarea, { key: "Enter", isComposing: true }),
    ).toBe(true);
    expect(submit).not.toHaveBeenCalled();
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(submit).toHaveBeenCalledExactlyOnceWith({
      answers: { q0: { selected: [], freeText: "Custom" } },
    });
  });

  it("submits from the free-text field with the submit shortcut too", () => {
    const submit = vi.fn(async () => undefined);
    const slot = render(singleSelect, { submit });
    fireEvent.keyDown(document.body, { key: "3" });
    const textarea = slot.getByLabelText("Database answer");
    fireEvent.change(textarea, { target: { value: "Custom" } });
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("leaves Enter in a touch keyboard's free-text field for newlines, like the composer", () => {
    vi.mocked(window.matchMedia).mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("pointer: coarse"),
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as MediaQueryList,
    );
    const submit = vi.fn(async () => undefined);
    const slot = render(singleSelect, { submit });
    fireEvent.click(getOptionByText(slot, "Other…"));
    const textarea = slot.getByLabelText("Database answer");
    fireEvent.change(textarea, { target: { value: "Custom" } });
    expect(fireEvent.keyDown(textarea, { key: "Enter" })).toBe(true);
    expect(submit).not.toHaveBeenCalled();
  });

  it("uses the compact labels when the host is compact", () => {
    const slot = render(singleSelect, { density: "compact" });
    expect(getButtonByText(slot, "Submit")).toBeTruthy();
    expect(slot.queryByText("Submit answer")).toBeNull();
  });

  it("closes the inline form on Cancel without cancelling the question", () => {
    const cancel = vi.fn(async () => undefined);
    const closeInline = vi.fn();
    const slot = render(singleSelect, {
      density: "compact",
      cancel,
      closeInline,
    });

    fireEvent.click(getButtonByText(slot, "Cancel"));

    expect(closeInline).toHaveBeenCalledTimes(1);
    expect(cancel).not.toHaveBeenCalled();
  });

  it("hides the compact prompt only when the host already shows that text", () => {
    const prompt = "Which database should we use?";
    const shownAbove = render(singleSelect, {
      density: "compact",
      promptShownAbove: prompt,
    });
    expect(shownAbove.getAllByText(prompt)).toHaveLength(1);
    cleanup();

    const labelAbove = render(singleSelect, {
      density: "compact",
      promptShownAbove: "Database",
    });
    expect(labelAbove.getAllByText(prompt)).toHaveLength(2);
  });

  it("submits the selected option value", () => {
    const submit = vi.fn<(value: InteractionResponse) => Promise<void>>(
      async () => undefined,
    );
    const slot = render(singleSelect, { submit });

    expect(slot.getAllByText("Which database should we use?")).toHaveLength(2);
    fireEvent.click(getOptionByText(slot, "SQLite"));
    fireEvent.click(getButtonByText(slot, "Submit answer"));

    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0]?.[0]).toEqual({
      answers: { q0: { selected: ["q0o1"] } },
    } satisfies InteractionResponse);
  });

  it("ignores answer shortcuts in an unfocused pane", () => {
    pane.isFocused = false;
    const slot = render(singleSelect);
    fireEvent.keyDown(window, { key: "1" });
    expect(getOptionByText(slot, "Postgres").getAttribute("aria-checked")).toBe(
      "false",
    );
  });

  it("blocks submission until something is chosen", () => {
    const slot = render(singleSelect);
    const submitButton = getButtonByText(slot, "Submit answer");

    expect(submitButton.disabled).toBe(true);
    fireEvent.click(getOptionByText(slot, "Postgres"));
    expect(submitButton.disabled).toBe(false);
  });

  it("reveals an option preview only while that option is selected", () => {
    const slot = render(singleSelect);
    const preview = "CREATE TABLE users (id uuid primary key);";

    expect(slot.queryByText(preview)).toBeNull();
    fireEvent.click(getOptionByText(slot, "Postgres"));
    expect(slot.getByText(preview)).toBeTruthy();

    fireEvent.click(getOptionByText(slot, "SQLite"));
    expect(slot.queryByText(preview)).toBeNull();
  });

  it("makes 'Other' and a real option mutually exclusive", () => {
    const submit = vi.fn<(value: InteractionResponse) => Promise<void>>(
      async () => undefined,
    );
    const slot = render(singleSelect, { submit });

    fireEvent.click(getOptionByText(slot, "Postgres"));
    fireEvent.click(getOptionByText(slot, "Other…"));
    const textarea = slot.getByLabelText("Database answer");
    fireEvent.change(textarea, { target: { value: "DuckDB" } });
    fireEvent.click(getButtonByText(slot, "Submit answer"));

    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0]?.[0]).toEqual({
      answers: { q0: { selected: [], freeText: "DuckDB" } },
    } satisfies InteractionResponse);
  });

  it("ignores number keys typed into the free-text box", () => {
    const slot = render(singleSelect);
    fireEvent.click(getOptionByText(slot, "Other…"));
    const textarea = slot.getByLabelText("Database answer");

    fireEvent.keyDown(textarea, { key: "1" });

    expect(getOptionByText(slot, "Postgres").getAttribute("aria-checked")).toBe(
      "false",
    );
  });
});

describe("варианты ответа как нативный выбор", () => {
  const questions = {
    questions: [
      ...singleSelect.questions,
      {
        ...singleSelect.questions[0]!,
        id: "q1",
        prompt: "Which extras?",
        shortLabel: "Extras",
        multiSelect: true,
      },
    ],
  };
  async function press(key: string) {
    const target = document.activeElement!;
    await act(async () => {
      fireEvent.keyDown(target, { key });
      await new Promise((resolve) => setTimeout(resolve, 0));
      fireEvent.keyUp(document.activeElement!, { key });
    });
  }
  const checked = (slot: ReturnType<typeof render>, role: string) =>
    slot
      .getAllByRole(role)
      .map((option) => option.getAttribute("aria-checked"));

  it("называет группу текстом вопроса и связывает вариант с описанием", () => {
    const slot = render(singleSelect);
    const group = slot.getByRole("radiogroup", {
      name: "Which database should we use?",
    });
    expect(group.getAttribute("aria-required")).toBe("true");
    const option = slot.getByRole("radio", { name: "SQLite" });
    expect(
      document.getElementById(option.getAttribute("aria-describedby")!)
        ?.textContent,
    ).toBe("Embedded, zero setup.");
    expect(slot.queryByRole("group")).toBeNull();
    expect(
      slot
        .getByRole("radio", { name: "Other…" })
        .hasAttribute("aria-describedby"),
    ).toBe(false);
  });

  it("называет группу флажков текстом вопроса", () => {
    const slot = render({ questions: [questions.questions[1]!] });
    expect(slot.getByRole("group", { name: "Which extras?" })).toBeTruthy();
    fireEvent.click(slot.getByRole("checkbox", { name: "Postgres" }));
    fireEvent.click(slot.getByRole("checkbox", { name: "SQLite" }));
    expect(checked(slot, "checkbox")).toEqual(["true", "true", "false"]);
  });

  it("оставляет в группе одну точку остановки Tab", async () => {
    const slot = render(singleSelect);
    const stops = () =>
      slot.getAllByRole("radio").filter((option) => option.tabIndex === 0);
    act(() => slot.getByRole("radiogroup").focus());
    expect(document.activeElement).toBe(getOptionByText(slot, "Postgres"));
    expect(checked(slot, "radio")).toEqual(["false", "false", "false"]);
    expect(stops()).toEqual([getOptionByText(slot, "Postgres")]);
    await press("ArrowDown");
    expect(stops()).toEqual([getOptionByText(slot, "SQLite")]);
  });

  it.each([
    ["ArrowDown", "ArrowUp"],
    ["ArrowRight", "ArrowLeft"],
  ])(
    "меняет ответ клавишами %s и %s без перехода и отправки",
    async (forward, backward) => {
      const submit = vi.fn(async () => undefined);
      const slot = render(questions, { submit });
      act(() => getOptionByText(slot, "Postgres").focus());
      await press(forward);
      expect(checked(slot, "radio")).toEqual(["false", "true", "false"]);
      expect(document.activeElement).toBe(getOptionByText(slot, "SQLite"));
      await press(backward);
      expect(checked(slot, "radio")).toEqual(["true", "false", "false"]);
      expectActiveTab(slot, "Database");
      expect(submit).not.toHaveBeenCalled();
    },
  );

  it("меняет ответ, даже если стрелку отпустили раньше, чем перешёл фокус", async () => {
    const slot = render(singleSelect);
    act(() => getOptionByText(slot, "Postgres").focus());
    await act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
      fireEvent.keyUp(document.activeElement!, { key: "ArrowDown" });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.activeElement).toBe(getOptionByText(slot, "SQLite"));
    expect(checked(slot, "radio")).toEqual(["false", "true", "false"]);
  });

  it("не уводит фокус в поле, когда «Другой ответ» выбран стрелкой, и отдаёт его по Enter", async () => {
    const slot = render(singleSelect);
    act(() => getOptionByText(slot, "SQLite").focus());
    await press("ArrowDown");
    const field = slot.getByLabelText("Database answer");
    expect(document.activeElement).toBe(getOptionByText(slot, "Other…"));
    await press("ArrowDown");
    expect(checked(slot, "radio")).toEqual(["true", "false", "false"]);
    expect(field.isConnected).toBe(false);
    await press("ArrowUp");
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(document.activeElement).toBe(slot.getByLabelText("Database answer"));
  });

  it.each(["строке", "цифре"])(
    "переводит фокус в поле уже выбранного «Другого ответа» по %s",
    async (way) => {
      const slot = render(singleSelect);
      act(() => getOptionByText(slot, "SQLite").focus());
      await press("ArrowDown");
      if (way === "цифре") fireEvent.keyDown(document.body, { key: "3" });
      else {
        fireEvent.pointerDown(slot.getByText("Other…"));
        fireEvent.click(slot.getByText("Other…"));
      }
      expect(document.activeElement).toBe(
        slot.getByLabelText("Database answer"),
      );
    },
  );

  it("по Enter сначала выбирает вариант, затем переходит дальше", () => {
    const slot = render(questions);
    const option = getOptionByText(slot, "SQLite");
    act(() => option.focus());
    fireEvent.keyDown(option, { key: "Enter" });
    expect(checked(slot, "radio")).toEqual(["false", "true", "false"]);
    fireEvent.keyDown(option, { key: "Enter", repeat: true });
    expectActiveTab(slot, "Database");
    fireEvent.keyDown(option, { key: "Enter" });
    expectActiveTab(slot, "Extras");
  });

  it("не пропускает вопросы и не отправляет форму, пока Enter удерживают", () => {
    const submit = vi.fn(async () => undefined);
    const optional = questions.questions.map((question) => ({
      ...question,
      required: false,
    }));
    const slot = render({ questions: optional }, { submit });
    const option = getOptionByText(slot, "SQLite");
    fireEvent.click(option);
    act(() => option.focus());
    fireEvent.keyDown(option, { key: "Enter" });
    const root = document.activeElement!;
    expect(root.hasAttribute("data-question-form")).toBe(true);
    expect(fireEvent.keyDown(root, { key: "Enter", repeat: true })).toBe(false);
    expectActiveTab(slot, "Extras");
    expect(submit).not.toHaveBeenCalled();
    fireEvent.keyDown(root, { key: "Enter" });
    expect(submit).toHaveBeenCalledOnce();
  });

  it("не отправляет ответ и не вставляет перенос, пока Enter удерживают в поле", () => {
    const submit = vi.fn(async () => undefined);
    const slot = render(singleSelect, { submit });
    fireEvent.click(slot.getByText("Other…"));
    const field = slot.getByLabelText("Database answer");
    fireEvent.change(field, { target: { value: "Files" } });
    expect(fireEvent.keyDown(field, { key: "Enter", repeat: true })).toBe(
      false,
    );
    expect(submit).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(submit).toHaveBeenCalledOnce();
  });

  it("по Enter на флажке отправляет ответ и не снимает выбор", () => {
    const submit = vi.fn(async () => undefined);
    const slot = render({ questions: [questions.questions[1]!] }, { submit });
    const option = getOptionByText(slot, "SQLite");
    act(() => option.focus());
    fireEvent.keyDown(option, { key: "Enter" });
    expect(submit).not.toHaveBeenCalled();
    fireEvent.keyDown(option, { key: "Enter" });
    expect(submit).toHaveBeenCalledExactlyOnceWith({
      answers: { q1: { selected: ["q0o1"] } },
    });
  });

  it("выбирает вариант щелчком по описанию", () => {
    const slot = render(singleSelect);
    fireEvent.click(slot.getByText("Embedded, zero setup."));
    expect(checked(slot, "radio")).toEqual(["false", "true", "false"]);
  });

  it("не меняет ответ в отключённой форме", () => {
    const slot = render(singleSelect, { disabled: true });
    fireEvent.click(slot.getByText("SQLite"));
    fireEvent.keyDown(document.body, { key: "2" });
    expect(checked(slot, "radio")).toEqual(["false", "false", "false"]);
    expect(getOptionByText(slot, "SQLite").disabled).toBe(true);
  });
});

describe("multi-select and multi-question flows", () => {
  const multi: InteractionPayload = {
    questions: [
      {
        id: "q0",
        prompt: "Which extras?",
        shortLabel: "Extras",
        multiSelect: true,
        allowFreeText: true,
        required: true,
        options: [
          { value: "q0o0", label: "Metrics", description: "Prometheus." },
          { value: "q0o1", label: "Tracing", description: "OTel." },
        ],
      },
      {
        id: "q1",
        prompt: "Which database?",
        shortLabel: "Database",
        multiSelect: false,
        allowFreeText: true,
        required: true,
        options: [
          { value: "q1o0", label: "Postgres", description: "Server." },
          { value: "q1o1", label: "SQLite", description: "Embedded." },
        ],
      },
    ],
  };

  it("различает номер шага и заполненные сегменты при переходе к пропуску", () => {
    const slot = render(multi, { language: "ru", density: "compact" });
    const progress = slot.getByRole("progressbar", { name: "Ответы" });
    const filled = () =>
      Array.from(
        progress.children,
        (segment) =>
          !segment.firstElementChild!.classList.contains("scale-x-0"),
      );
    expect(slot.getByText("Вопрос 1 из 2")).toBeTruthy();
    expect(progress.getAttribute("aria-valuemax")).toBe("2");
    expect(filled()).toEqual([false, false]);

    fireEvent.click(getButtonByText(slot, "Далее"));
    expect(slot.getByText("Вопрос 2 из 2")).toBeTruthy();
    expect(progress.getAttribute("aria-valuenow")).toBe("0");
    expect(getButtonByText(slot, "Database").getAttribute("aria-current")).toBe(
      "step",
    );
    const step = () => slot.container.querySelector("fieldset")!.parentElement!;
    const next = step();
    expect(next.classList.contains("motion-safe:slide-in-from-right-4")).toBe(
      true,
    );
    fireEvent.keyDown(document.body, { key: "2" });
    expect(step()).toBe(next);
    expect(filled()).toEqual([false, true]);
    expect(progress.getAttribute("aria-valuetext")).toBe("Отвечено 1 из 2");
    expect(getButtonByText(slot, "Отправить").disabled).toBe(true);

    fireEvent.click(getButtonByText(slot, "К вопросу № 1"));
    expect(slot.getByText("Вопрос 1 из 2")).toBeTruthy();
    expect(step().classList.contains("motion-safe:slide-in-from-left-4")).toBe(
      true,
    );
    expect(document.activeElement).toBe(
      slot.container.querySelector("[data-question-form]"),
    );
    expect(filled()).toEqual([false, true]);
    fireEvent.click(getOptionByText(slot, "Tracing"));
    expect(filled()).toEqual([true, true]);
    expect(getButtonByText(slot, "Отправить").disabled).toBe(false);
    fireEvent.click(getOptionByText(slot, "Tracing"));
    expect(filled()).toEqual([false, true]);
    expect(getButtonByText(slot, "Отправить").disabled).toBe(true);
  });

  it("при переходах с клавиатуры не теряет фокус и текст ответа", () => {
    const slot = render(multi);
    const progress = slot.getByRole("progressbar", { name: "Answers" });
    fireEvent.keyDown(document.body, { key: "3" });
    const input = slot.getByRole("textbox");
    fireEvent.change(input, { target: { value: "  " } });
    expect(progress.getAttribute("aria-valuenow")).toBe("0");
    fireEvent.change(input, { target: { value: "Note" } });
    expect(progress.getAttribute("aria-valuenow")).toBe("1");
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(slot.getByText("Question 2 of 2")).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    const restored = slot.getByRole("textbox");
    expect(document.activeElement).toBe(restored);
    expect(restored).toHaveProperty("value", "Note");
    expect(progress.getAttribute("aria-valuetext")).toBe("Answered 1 of 2");
  });

  it("переходит к пропущенному вопросу и отправляет все ответы без повторного обхода", async () => {
    const submit = vi.fn(async () => undefined);
    const slot = render(
      {
        questions: [
          multi.questions[0]!,
          { ...multi.questions[1]!, options: [] },
          { ...multi.questions[0]!, id: "q2", shortLabel: "Поля" },
          { ...multi.questions[1]!, id: "q3", shortLabel: "Итог" },
        ],
      },
      { submit, language: "ru", density: "compact" },
    );

    expect(slot.getByText("Отвечено 0 из 4")).toBeTruthy();
    fireEvent.click(getOptionByText(slot, "Metrics"));
    fireEvent.click(getOptionByText(slot, "Tracing"));
    expect(slot.getByText("Отвечено 1 из 4")).toBeTruthy();
    fireEvent.click(getButtonByText(slot, "Далее"));
    fireEvent.change(slot.getByRole("textbox"), { target: { value: "  " } });
    fireEvent.click(getButtonByText(slot, "Поля"));
    fireEvent.click(getOptionByText(slot, "Tracing"));
    fireEvent.click(getButtonByText(slot, "Итог"));
    fireEvent.click(getOptionByText(slot, "Другой ответ…"));
    fireEvent.change(slot.getByRole("textbox"), {
      target: { value: "Кратко" },
    });
    expect(slot.getByText("Отвечено 3 из 4")).toBeTruthy();
    expect(getButtonByText(slot, "Отправить").disabled).toBe(true);
    fireEvent.keyDown(slot.getByRole("textbox"), { key: "Enter" });
    expect(submit).not.toHaveBeenCalled();

    fireEvent.click(getButtonByText(slot, "К вопросу № 2"));
    expectActiveTab(slot, "Database");
    expect(slot.getByText("Обязательный вопрос")).toBeTruthy();
    expect(getButtonByText(slot, "Отправить").disabled).toBe(true);
    expect(slot.queryByText("К вопросу № 2")).toBeNull();
    expect(slot.getByRole("textbox")).toHaveProperty("value", "  ");
    fireEvent.change(slot.getByRole("textbox"), {
      target: { value: " Сводка " },
    });
    expect(slot.getByText("Отвечено 4 из 4")).toBeTruthy();
    expect(slot.getByText("Всё заполнено")).toBeTruthy();
    await act(async () => fireEvent.click(getButtonByText(slot, "Отправить")));
    expect(submit).toHaveBeenCalledExactlyOnceWith({
      answers: {
        q0: { selected: ["q0o0", "q0o1"] },
        q1: { selected: [], freeText: "Сводка" },
        q2: { selected: ["q0o1"] },
        q3: { selected: [], freeText: "Кратко" },
      },
    });
  });

  it("ищет первый обязательный пропуск, учитывает снятие выбора и пропускает необязательные", async () => {
    const submit = vi.fn(async () => undefined);
    const slot = render(
      {
        questions: [
          {
            ...multi.questions[1]!,
            id: "opt",
            shortLabel: "Notes",
            required: false,
          },
          ...multi.questions,
          { ...multi.questions[0]!, id: "last", shortLabel: "Final" },
        ],
      },
      { submit },
    );
    fireEvent.click(getButtonByText(slot, "Final"));
    fireEvent.click(getOptionByText(slot, "Metrics"));
    expect(slot.getByText("Answered 1 of 4")).toBeTruthy();
    fireEvent.click(getButtonByText(slot, "Go to question 2"));
    expectActiveTab(slot, "Extras");
    expect(document.activeElement?.hasAttribute("data-question-form")).toBe(
      true,
    );
    fireEvent.click(getOptionByText(slot, "Tracing"));
    expect(slot.getByText("Go to question 3")).toBeTruthy();
    expect(getButtonByText(slot, "Submit answer").disabled).toBe(true);
    fireEvent.click(getOptionByText(slot, "Tracing"));
    expect(slot.getByText("Answered 1 of 4")).toBeTruthy();
    expect(slot.queryByText("Go to question 3")).toBeNull();
    fireEvent.click(getOptionByText(slot, "Tracing"));
    fireEvent.click(getButtonByText(slot, "Go to question 3"));
    fireEvent.keyDown(document.activeElement!, { key: "2" });
    expect(slot.getByText("Answered 3 of 4")).toBeTruthy();
    expect(slot.queryByText("All answered")).toBeNull();
    expect(slot.queryByText(/Go to question/)).toBeNull();
    await act(async () =>
      fireEvent.click(getButtonByText(slot, "Submit answer")),
    );
    expect(submit).toHaveBeenCalledExactlyOnceWith({
      answers: {
        q0: { selected: ["q0o1"] },
        q1: { selected: ["q1o1"] },
        last: { selected: ["q0o0"] },
      },
    });
  });

  it("восстанавливает позицию и блокирует переход при отправке черновика", () => {
    const draftKey = "thr_draft:pint_missing";
    const storageKey = `pult.question-draft.v1:${draftKey}`;
    const original = window.localStorage.getItem(storageKey);
    try {
      const first = render(multi, { draftKey });
      fireEvent.click(getButtonByText(first, "Database"));
      fireEvent.keyDown(document.body, { key: "2" });
      first.unmount();
      const restored = render(multi, { draftKey, disabled: true });
      expect(restored.getByText("Answered 1 of 2")).toBeTruthy();
      expect(restored.getByText("Question 2 of 2")).toBeTruthy();
      expect(
        restored.getByRole("progressbar").getAttribute("aria-valuenow"),
      ).toBe("1");
      const jump = getButtonByText(restored, "Go to question 1");
      expect(jump.disabled).toBe(true);
      fireEvent.click(jump);
      expectActiveTab(restored, "Database");
    } finally {
      if (original === null) window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, original);
    }
  });

  it("restores partial selections, free text, and the current question after navigation and from saved storage", () => {
    const draftKey = "thr_draft:pint_draft";
    const storageKey = `pult.question-draft.v1:${draftKey}`;
    const original = window.localStorage.getItem(storageKey);
    try {
      const slot = render(multi, { draftKey });
      fireEvent.click(getOptionByText(slot, "Metrics"));
      fireEvent.click(getOptionByText(slot, "Tracing"));
      fireEvent.click(getButtonByText(slot, "Next"));
      fireEvent.click(getOptionByText(slot, "Other…"));
      fireEvent.change(slot.getByLabelText("Database answer"), {
        target: { value: "  DuckDB\nwith extensions  " },
      });
      slot.unmount();

      const restored = render(multi, { draftKey });
      expectActiveTab(restored, "Database");
      expect(restored.getByText("Answered 2 of 2")).toBeTruthy();
      expect(restored.getByLabelText("Database answer")).toHaveProperty(
        "value",
        "  DuckDB\nwith extensions  ",
      );
      fireEvent.click(getButtonByText(restored, "Back"));
      expect(
        getOptionByText(restored, "Metrics").getAttribute("aria-checked"),
      ).toBe("true");
      expect(
        getOptionByText(restored, "Tracing").getAttribute("aria-checked"),
      ).toBe("true");
      restored.unmount();

      const saved = window.localStorage.getItem(storageKey);
      expect(saved).not.toBeNull();
      const freshKey = "thr_draft:pint_reloaded";
      window.localStorage.setItem(`pult.question-draft.v1:${freshKey}`, saved!);
      const reloaded = render(multi, { draftKey: freshKey });
      expect(
        getOptionByText(reloaded, "Metrics").getAttribute("aria-checked"),
      ).toBe("true");
      fireEvent.click(getButtonByText(reloaded, "Next"));
      expect(reloaded.getByLabelText("Database answer")).toHaveProperty(
        "value",
        "  DuckDB\nwith extensions  ",
      );
      reloaded.unmount();
      window.localStorage.removeItem(`pult.question-draft.v1:${freshKey}`);
    } finally {
      if (original === null) window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, original);
    }
  });

  it.each(["submit", "cancel"] as const)(
    "retains drafts on failed %s and clears them only after success",
    async (action) => {
      const draftKey = `thr_draft:pint_${action}`;
      const storageKey = `pult.question-draft.v1:${draftKey}`;
      const original = window.localStorage.getItem(storageKey);
      try {
        const handler = vi.fn<() => Promise<void>>(async () => {
          throw new Error("offline");
        });
        const slot = render(singleSelect, { draftKey, [action]: handler });
        fireEvent.click(getOptionByText(slot, "SQLite"));
        const buttonLabel = action === "submit" ? "Submit answer" : "Cancel";
        await act(async () =>
          fireEvent.click(getButtonByText(slot, buttonLabel)),
        );
        slot.unmount();
        let finish: () => void = () => {};
        handler.mockImplementation(
          () =>
            new Promise<void>((resolve) => {
              finish = resolve;
            }),
        );
        const restored = render(singleSelect, { draftKey, [action]: handler });
        expect(
          getOptionByText(restored, "SQLite").getAttribute("aria-checked"),
        ).toBe("true");
        fireEvent.click(getButtonByText(restored, buttonLabel));
        expect(window.localStorage.getItem(storageKey)).not.toBeNull();
        restored.unmount();
        await act(async () => finish());
        expect(window.localStorage.getItem(storageKey)).toBeNull();
        const cleared = render(singleSelect, { draftKey });
        expect(
          getOptionByText(cleared, "SQLite").getAttribute("aria-checked"),
        ).toBe("false");
        cleared.unmount();
      } finally {
        if (original === null) window.localStorage.removeItem(storageKey);
        else window.localStorage.setItem(storageKey, original);
      }
    },
  );

  it.each(["submit", "cancel"] as const)(
    "keeps answers on screen and locks the form after a successful %s",
    async (action) => {
      const draftKey = `thr_draft:pint_settled_${action}`;
      const storageKey = `pult.question-draft.v1:${draftKey}`;
      try {
        const slot = render(singleSelect, {
          draftKey,
          [action]: async () => {},
        });
        fireEvent.click(getOptionByText(slot, "SQLite"));
        const buttonLabel = action === "submit" ? "Submit answer" : "Cancel";
        await act(async () =>
          fireEvent.click(getButtonByText(slot, buttonLabel)),
        );
        expect(window.localStorage.getItem(storageKey)).toBeNull();
        expect(
          getOptionByText(slot, "SQLite").getAttribute("aria-checked"),
        ).toBe("true");
        expect(getButtonByText(slot, "Submit answer").disabled).toBe(true);
        expect(getButtonByText(slot, "Cancel").disabled).toBe(true);
      } finally {
        window.localStorage.removeItem(storageKey);
      }
    },
  );

  it("advances and submits multiple questions entirely by keyboard", () => {
    const submit = vi.fn(async () => undefined);
    const slot = render(multi, { submit });
    fireEvent.keyDown(document.body, { key: "1" });
    fireEvent.keyDown(document.activeElement!, { key: "2" });
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expectActiveTab(slot, "Database");
    expect(submit).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement!, { key: "2" });
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(submit).toHaveBeenCalledExactlyOnceWith({
      answers: {
        q0: { selected: ["q0o0", "q0o1"] },
        q1: { selected: ["q1o1"] },
      },
    });
  });

  it("keeps several options selected and walks both questions before submitting", () => {
    const submit = vi.fn<(value: InteractionResponse) => Promise<void>>(
      async () => undefined,
    );
    const slot = render(multi, { submit });

    expectActiveTab(slot, "Extras");
    fireEvent.click(getOptionByText(slot, "Metrics"));
    fireEvent.click(getOptionByText(slot, "Tracing"));
    fireEvent.click(getButtonByText(slot, "Next"));

    expectActiveTab(slot, "Database");
    fireEvent.click(getOptionByText(slot, "Postgres"));
    fireEvent.click(getButtonByText(slot, "Submit answer"));

    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0]?.[0]).toEqual({
      answers: {
        q0: { selected: ["q0o0", "q0o1"] },
        q1: { selected: ["q1o0"] },
      },
    } satisfies InteractionResponse);
  });

  it("submits once every required question is answered, leaving a blank optional one out (#6131)", () => {
    const submit = vi.fn(async () => undefined);
    const slot = render(
      {
        questions: [
          multi.questions[1]!,
          {
            id: "notes",
            prompt: "Anything else?",
            shortLabel: "Notes",
            multiSelect: false,
            allowFreeText: true,
            options: [],
            required: false,
          },
        ],
      },
      { submit },
    );

    fireEvent.click(getButtonByText(slot, "Next"));
    expect(slot.getByText("Optional")).toBeTruthy();
    expect(slot.getByText("Go to question 1")).toBeTruthy();
    expect(getButtonByText(slot, "Submit answer").disabled).toBe(true);
    fireEvent.click(getButtonByText(slot, "Back"));
    fireEvent.click(getOptionByText(slot, "SQLite"));
    fireEvent.click(getButtonByText(slot, "Next"));
    fireEvent.click(getButtonByText(slot, "Submit answer"));

    expect(submit).toHaveBeenCalledExactlyOnceWith({
      answers: { q1: { selected: ["q1o1"] } },
    });
  });

  it("submits, switches questions, and cancels by keyboard with focus on an option button (#6321)", () => {
    const submit = vi.fn(async () => undefined);
    const cancel = vi.fn(async () => undefined);
    const slot = render(multi, { submit, cancel });
    const metrics = getOptionByText(slot, "Metrics");
    fireEvent.click(metrics);
    metrics.focus();

    fireEvent.keyDown(metrics, { key: "ArrowRight" });
    expectActiveTab(slot, "Database");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expectActiveTab(slot, "Extras");

    fireEvent.keyDown(document.activeElement!, { key: "Enter", ctrlKey: true });
    expectActiveTab(slot, "Database");
    expect(
      getButtonByText(slot, "Submit answer").getAttribute("aria-keyshortcuts"),
    ).toBe("Control+Enter");
    const sqlite = getOptionByText(slot, "SQLite");
    fireEvent.click(sqlite);
    sqlite.focus();
    fireEvent.keyDown(sqlite, { key: "Enter", ctrlKey: true });
    expect(submit).toHaveBeenCalledExactlyOnceWith({
      answers: {
        q0: { selected: ["q0o0"] },
        q1: { selected: ["q1o1"] },
      },
    });
    expect(cancel).not.toHaveBeenCalled();
  });

  it("moves to the next question with Enter in a free-text field and keeps arrows for the text", () => {
    const slot = render(multi);
    fireEvent.click(getOptionByText(slot, "Other…"));
    const textarea = slot.getByLabelText("Extras answer");
    fireEvent.change(textarea, { target: { value: "Logs" } });
    expect(fireEvent.keyDown(textarea, { key: "ArrowRight" })).toBe(true);
    expectActiveTab(slot, "Extras");
    fireEvent.keyDown(textarea, { key: "Enter" });
    expectActiveTab(slot, "Database");
    expect(document.activeElement?.hasAttribute("data-question-form")).toBe(
      true,
    );
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expectActiveTab(slot, "Extras");
  });

  it("cancels with the cancel shortcut from the card and from its free-text field", () => {
    const cancel = vi.fn(async () => undefined);
    const slot = render(multi, { cancel });
    fireEvent.click(getOptionByText(slot, "Other…"));
    fireEvent.keyDown(slot.getByLabelText("Extras answer"), {
      key: ".",
      ctrlKey: true,
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("leaves the shortcuts to other text fields while a question is open", () => {
    const submit = vi.fn(async () => undefined);
    const cancel = vi.fn(async () => undefined);
    const slot = render(multi, { submit, cancel });
    fireEvent.click(getOptionByText(slot, "Metrics"));
    const composer = document.createElement("textarea");
    document.body.append(composer);
    try {
      composer.focus();
      for (const key of ["Enter", "."]) {
        expect(fireEvent.keyDown(composer, { key, ctrlKey: true })).toBe(true);
      }
      expect(fireEvent.keyDown(composer, { key: "ArrowRight" })).toBe(true);
      expectActiveTab(slot, "Extras");
      expect(cancel).not.toHaveBeenCalled();
      fireEvent.keyDown(document.body, { key: "Enter", ctrlKey: true });
      expectActiveTab(slot, "Database");
    } finally {
      composer.remove();
    }
  });
});

describe("question answer dictation", () => {
  it("appends a transcript to the latest edited answer without submitting", async () => {
    const submit = vi.fn(async () => undefined);
    const slot = render(singleSelect, { submit });
    fireEvent.click(getOptionByText(slot, "Other…"));
    const input = slot.getByRole("textbox");
    fireEvent.change(input, { target: { value: "Initial" } });
    const recording = vi.mocked(useVoiceInput).mock.calls.at(-1)?.[0];
    fireEvent.click(slot.getByRole("button", { name: "Start voice input" }));
    fireEvent.change(input, { target: { value: "Edited" } });
    await act(async () => {
      await recording?.onTranscript("dictated answer", "insert");
    });
    expect(input).toHaveProperty("value", "Edited dictated answer");
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(getButtonByText(slot, "Submit answer"));
    expect(submit).toHaveBeenCalledWith({
      answers: { q0: { selected: [], freeText: "Edited dictated answer" } },
    });
  });

  it("ignores late transcripts after the custom answer is closed", async () => {
    const slot = render(singleSelect);
    fireEvent.click(getOptionByText(slot, "Other…"));
    fireEvent.change(slot.getByRole("textbox"), {
      target: { value: "Keep this" },
    });
    const recording = vi.mocked(useVoiceInput).mock.calls.at(-1)?.[0];
    fireEvent.click(getOptionByText(slot, "Postgres"));
    fireEvent.click(getOptionByText(slot, "Other…"));
    await act(async () => {
      await recording?.onTranscript("discard this", "insert");
    });
    expect(slot.getByRole("textbox")).toHaveProperty("value", "Keep this");
  });

  it("blocks navigation and submission while transcription is pending", () => {
    const idle = vi.mocked(useVoiceInput)({
      recordingKey: null,
      onTranscript: vi.fn(),
      onTranscribe: vi.fn(),
    });
    vi.mocked(useVoiceInput).mockReturnValue({
      ...idle,
      state: "transcribing",
      isProcessing: true,
      isListening: true,
    });
    const submit = vi.fn(async () => undefined);
    const slot = render(singleSelect, { submit });
    fireEvent.click(getOptionByText(slot, "Other…"));
    const input = slot.getByRole("textbox");
    fireEvent.change(input, { target: { value: "Typed answer" } });
    expect(getButtonByText(slot, "Submit answer").disabled).toBe(true);
    fireEvent.keyDown(input, { key: "Enter", metaKey: true });
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(slot.getByRole("button", { name: "Cancel transcription" }));
    expect(idle.cancel).toHaveBeenCalledOnce();
  });
});

describe("question tabs on a narrow card", () => {
  const TAB_WIDTH = 60;
  const VIEWPORT_WIDTH = 150;
  const scrollLefts = new WeakMap<Element, number>();
  const stubbed: Array<[keyof HTMLElement, PropertyDescriptor | undefined]> =
    [];

  function isViewport(element: Element): boolean {
    return element.hasAttribute("data-question-tabs");
  }

  function tabIndex(element: Element): number | null {
    const parent = element.parentElement;
    if (!parent || !isViewport(parent)) return null;
    return Array.from(parent.children).indexOf(element);
  }

  function stub(name: keyof HTMLElement, descriptor: PropertyDescriptor) {
    stubbed.push([
      name,
      Object.getOwnPropertyDescriptor(HTMLElement.prototype, name),
    ]);
    Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      ...descriptor,
    });
  }

  function stubGeometry(tabCount: number) {
    const scrollWidth = tabCount * TAB_WIDTH;
    const maxScrollLeft = Math.max(0, scrollWidth - VIEWPORT_WIDTH);
    stub("clientWidth", {
      get(this: HTMLElement) {
        return isViewport(this) ? VIEWPORT_WIDTH : 0;
      },
    });
    stub("scrollWidth", {
      get(this: HTMLElement) {
        return isViewport(this) ? Math.max(scrollWidth, VIEWPORT_WIDTH) : 0;
      },
    });
    stub("offsetWidth", {
      get(this: HTMLElement) {
        return tabIndex(this) === null ? 0 : TAB_WIDTH;
      },
    });
    stub("offsetLeft", {
      get(this: HTMLElement) {
        return (tabIndex(this) ?? 0) * TAB_WIDTH;
      },
    });
    stub("scrollLeft", {
      get(this: HTMLElement) {
        return scrollLefts.get(this) ?? 0;
      },
      set(this: HTMLElement, value: number) {
        scrollLefts.set(this, Math.min(Math.max(0, value), maxScrollLeft));
      },
    });
  }

  afterEach(() => {
    for (const [name, descriptor] of stubbed.splice(0).reverse()) {
      if (descriptor) {
        Object.defineProperty(HTMLElement.prototype, name, descriptor);
      } else {
        Reflect.deleteProperty(HTMLElement.prototype, name);
      }
    }
  });

  function questionsFor(count: number): InteractionPayload {
    return {
      questions: Array.from({ length: count }, (_, index) => ({
        id: `q${index}`,
        prompt: `Question ${index + 1}?`,
        shortLabel: `Q${index + 1}`,
        multiSelect: false,
        allowFreeText: false,
        required: false,
        options: [{ value: `q${index}o0`, label: "Yes" }],
      })),
    };
  }

  function fades(slot: ReturnType<typeof render>) {
    const visible = (placement: string) =>
      slot.container
        .querySelector(`[data-overflow-fade="${placement}"]`)
        ?.classList.contains("opacity-100") ?? false;
    return { left: visible("left"), right: visible("right") };
  }

  function viewport(slot: ReturnType<typeof render>): HTMLElement {
    const element = slot.container.querySelector("[data-question-tabs]");
    if (!(element instanceof HTMLElement)) {
      throw new Error("question tabs are not rendered");
    }
    return element;
  }

  it("scrolls the current question's tab clear of the fade and fades only the edges with tabs past them", () => {
    stubGeometry(10);
    const slot = render(questionsFor(10));
    expect(viewport(slot).scrollLeft).toBe(0);
    expect(fades(slot)).toEqual({ left: false, right: true });

    fireEvent.click(getButtonByText(slot, "Q8"));
    expect(viewport(slot).scrollLeft).toBe(8 * TAB_WIDTH + 24 - VIEWPORT_WIDTH);
    expect(fades(slot)).toEqual({ left: true, right: true });

    fireEvent.click(getButtonByText(slot, "Next"));
    fireEvent.click(getButtonByText(slot, "Next"));
    expectActiveTab(slot, "Q10");
    expect(slot.getByText("Answered 0 of 10")).toBeTruthy();
    expect(slot.queryByText(/Go to question/)).toBeNull();
    expect(getButtonByText(slot, "Submit answer").disabled).toBe(false);
    expect(viewport(slot).scrollLeft).toBe(10 * TAB_WIDTH - VIEWPORT_WIDTH);
    expect(fades(slot)).toEqual({ left: true, right: false });

    fireEvent.click(getButtonByText(slot, "Q1"));
    expect(viewport(slot).scrollLeft).toBe(0);
    expect(fades(slot)).toEqual({ left: false, right: true });
  });

  it("shows no fade when every tab fits", () => {
    stubGeometry(2);
    const slot = render(questionsFor(2));
    fireEvent.click(getButtonByText(slot, "Next"));
    expectActiveTab(slot, "Q2");
    expect(fades(slot)).toEqual({ left: false, right: false });
  });
});
