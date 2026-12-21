// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderSlot } from "@pult/plugin-sdk/testing/app";
import type { ExperimentalDiffLineCommentRequest } from "@pult/plugin-sdk";
import { DiffLanguageContext } from "@pult/shared-ui/git-diff/files-view";
import { DiffReviewBar } from "./DiffReviewBar.js";
import {
  DiffReviewProvider,
  useDiffLineComments,
} from "./diff-review-context.js";
import { ReviewCommentBox } from "./ReviewCommentBox.js";
import {
  formatReviewCommentLocation,
  formatReviewMessage,
} from "./review-comments-format.js";
import {
  addReviewComment,
  getReviewComments,
  resetReviewCommentsStoreForTests,
  setReviewCommentEditing,
  updateReviewCommentBody,
  updateReviewCommentQuote,
  useReviewComments,
  type DiffReviewComment,
  type NewDiffReviewComment,
} from "./review-comments-store.js";

const THREAD = "thr-review";

function newComment(
  overrides: Partial<NewDiffReviewComment> = {},
): NewDiffReviewComment {
  return {
    path: "src/alpha.ts",
    side: "new",
    startLine: 12,
    endLine: 12,
    lines: [{ prefix: "+", text: "const total = sum(items);" }],
    ...overrides,
  };
}

function seedComment(
  body: string,
  overrides: Partial<NewDiffReviewComment> = {},
  threadId = THREAD,
): DiffReviewComment {
  const id = addReviewComment(threadId, newComment(overrides));
  updateReviewCommentBody(threadId, id, body);
  const stored = getReviewComments(threadId).find(
    (comment) => comment.id === id,
  );
  if (stored === undefined) throw new Error("seeded comment is missing");
  return stored;
}

function LiveCommentBoxes({ threadId }: { threadId: string }) {
  const comments = useReviewComments(threadId);
  return comments.map((comment) => (
    <ReviewCommentBox key={comment.id} threadId={threadId} comment={comment} />
  ));
}

function simulateReload() {
  resetReviewCommentsStoreForTests();
}

beforeEach(() => {
  window.localStorage.clear();
  resetReviewCommentsStoreForTests();
});

afterEach(cleanup);

describe("формат сообщения ревью", () => {
  it("ставит path:line, цитирует строку и добавляет текст комментария", () => {
    const comment = seedComment("Rename this to subtotal.");
    expect(formatReviewMessage([comment])).toBe(
      [
        "Review comments on the diff (1):",
        "",
        "1. src/alpha.ts:12",
        "```diff",
        "+const total = sum(items);",
        "```",
        "Rename this to subtotal.",
      ].join("\n"),
    );
  });

  it("помечает старую сторону и диапазон строк", () => {
    expect(
      formatReviewCommentLocation({
        path: "lib/beta.ts",
        side: "old",
        startLine: 4,
        endLine: 7,
      }),
    ).toBe("lib/beta.ts:4-7 (old)");
  });

  it("пишет абсолютный путь, если комментарий оставлен в репозитории треда", () => {
    expect(
      formatReviewCommentLocation({
        repository: "/work/ledger/",
        path: "lib/beta.ts",
        side: "new",
        startLine: 3,
        endLine: 3,
      }),
    ).toBe("/work/ledger/lib/beta.ts:3");
  });

  it("удлиняет ограждение, если в строке есть обратные кавычки", () => {
    const comment = seedComment("Why a template?", {
      lines: [{ prefix: " ", text: "const label = ```x```;" }],
    });
    const message = formatReviewMessage([comment]);
    expect(message).toContain("````diff\n const label = ```x```;\n````");
  });

  it("сортирует комментарии по файлу и строке", () => {
    const later = seedComment("Second", {
      path: "b.ts",
      endLine: 3,
      startLine: 3,
    });
    const earlier = seedComment("First", {
      path: "a.ts",
      endLine: 9,
      startLine: 9,
    });
    const message = formatReviewMessage([later, earlier]);
    expect(message.indexOf("1. a.ts:9")).toBeGreaterThan(-1);
    expect(message.indexOf("2. b.ts:3")).toBeGreaterThan(
      message.indexOf("1. a.ts:9"),
    );
  });
});

describe("хранилище черновиков ревью", () => {
  it("сохраняет комментарии треда после перезагрузки", () => {
    seedComment("Keep me");
    simulateReload();
    expect(getReviewComments(THREAD).map((comment) => comment.body)).toEqual([
      "Keep me",
    ]);
  });

  it("не смешивает комментарии разных тредов", () => {
    seedComment("Only here");
    expect(getReviewComments("thr-other")).toEqual([]);
  });

  it("игнорирует повреждённые данные в localStorage", () => {
    window.localStorage.setItem(
      `pult-git:diff-review:${THREAD}`,
      JSON.stringify({ version: 1, comments: [{ id: 1 }] }),
    );
    expect(getReviewComments(THREAD)).toEqual([]);
  });

  it("не путает одинаковые строки в разных репозиториях треда", () => {
    const first = addReviewComment(THREAD, {
      ...newComment(),
      repository: "/work/ledger",
    });
    const second = addReviewComment(THREAD, {
      ...newComment(),
      repository: "/work/site",
    });
    expect(second).not.toBe(first);
    expect(
      getReviewComments(THREAD).map((comment) => comment.repository),
    ).toEqual(["/work/ledger", "/work/site"]);
  });

  it("различает черновики на одинаковых строках локального diff и MR", () => {
    const local = seedComment("Local review.");
    const mergeRequestUrl =
      "https://git.example.test/team/ledger/-/merge_requests/12";
    const remote = seedComment("Review from MR.", { mergeRequestUrl });

    expect(remote.id).not.toBe(local.id);
    expect(formatReviewMessage([remote])).toContain(
      `Merge request: ${mergeRequestUrl}`,
    );
    expect(getReviewComments(THREAD)).toHaveLength(2);
  });

  it("повторный запрос на тот же диапазон открывает существующий комментарий", () => {
    const first = seedComment("Existing");
    const again = addReviewComment(THREAD, newComment());
    expect(again).toBe(first.id);
    expect(getReviewComments(THREAD)).toHaveLength(1);
  });
});

describe("изменение цитаты черновика ревью", () => {
  const quote = {
    side: "old",
    startLine: 10,
    endLine: 12,
    lines: [
      { prefix: " ", text: "start" },
      { prefix: "-", text: "removed" },
      { prefix: "-", text: "current" },
    ],
  } satisfies ExperimentalDiffLineCommentRequest;

  function seedDraft() {
    return seedComment("Saved", {
      side: "old",
      lines: [{ prefix: "-", text: "previous" }],
    });
  }

  function Comment() {
    const comments = useDiffLineComments("src/alpha.ts");
    const anchor = comments?.anchors[0];
    if (!comments || !anchor) return null;
    return (
      <>
        <button
          type="button"
          disabled={anchor.experimental_quote?.disabled}
          onClick={() => anchor.experimental_quote?.onChange(quote)}
        >
          Изменить цитату
        </button>
        {comments.render(anchor)}
      </>
    );
  }

  function Review() {
    return (
      <DiffReviewProvider threadId={THREAD}>
        <Comment />
      </DiffReviewProvider>
    );
  }

  it("оставляет правки в редакторе и сохраняет подтверждённую цитату после отмены правок текста", async () => {
    const saved = seedDraft();
    renderSlot({ component: Review }, {});
    const editor = await screen.findByRole("textbox");
    fireEvent.change(editor, { target: { value: "In progress" } });
    fireEvent.click(screen.getByText("Изменить цитату"));
    expect(
      screen.getByRole("textbox", {
        name: "Comment on src/alpha.ts:10-12 (old)",
      }),
    ).toHaveProperty("value", "In progress");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Saved")).toBeTruthy();
    simulateReload();
    expect(getReviewComments(THREAD)).toEqual([{ ...saved, ...quote }]);
  });

  it("отправляет подтверждённую цитату с последней правкой текста из редактора", async () => {
    seedDraft();
    const send = vi.fn(async () => ({ delivery: "queued" }));
    renderSlot(
      { component: Review },
      {},
      {
        sdk: { threads: { send } } as never,
      },
    );
    const editor = await screen.findByRole("textbox");
    fireEvent.change(editor, { target: { value: "Updated" } });
    fireEvent.click(screen.getByText("Изменить цитату"));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(getReviewComments(THREAD)).toEqual([]));
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        input: [
          expect.objectContaining({
            text: expect.stringContaining(
              "src/alpha.ts:10-12 (old)\n```diff\n start\n-removed\n-current\n```\nUpdated",
            ),
          }),
        ],
      }),
    );
  });

  it("не меняет сторону, конец, недоступные строки и удалённые комментарии", () => {
    const saved = seedDraft();
    for (const invalid of [
      { ...quote, side: "new" as const },
      { ...quote, startLine: 11, endLine: 13 },
      { ...quote, startLine: 0 },
      { ...quote, startLine: 13, lines: [] },
      { ...quote, lines: quote.lines.slice(1) },
      {
        ...quote,
        lines: [
          ...quote.lines.slice(0, 2),
          { prefix: "+" as const, text: "added" },
        ],
      },
    ]) {
      updateReviewCommentQuote(THREAD, saved.id, invalid);
    }
    updateReviewCommentQuote(THREAD, "removed", quote);
    expect(getReviewComments(THREAD)).toEqual([saved]);
  });

  it("передаёт новую цитату при пакетной отправке и сохраняет её при ошибке", async () => {
    const saved = seedDraft();
    setReviewCommentEditing(saved.id, false);
    let fail: (reason: Error) => void = () => {};
    const send = vi.fn(
      () =>
        new Promise<never>((_, reject) => {
          fail = reject;
        }),
    );
    function BatchReview() {
      return (
        <>
          <Review />
          <DiffReviewBar threadId={THREAD} environmentId={null} />
        </>
      );
    }
    renderSlot(
      { component: BatchReview },
      {},
      {
        sdk: { threads: { send } } as never,
      },
    );
    const handle = await screen.findByText("Изменить цитату");
    fireEvent.click(handle);
    fireEvent.click(screen.getByRole("button", { name: "Send to thread" }));
    expect(send).toHaveBeenCalledWith({
      threadId: THREAD,
      mode: "queue-if-active",
      input: [
        {
          type: "text",
          text: formatReviewMessage([{ ...saved, ...quote }]),
          mentions: [],
        },
      ],
    });
    expect(handle).toHaveProperty("disabled", true);
    updateReviewCommentQuote(THREAD, saved.id, {
      ...quote,
      startLine: 11,
      lines: quote.lines.slice(1),
    });
    await act(async () => fail(new Error("Unavailable")));
    expect(handle).toHaveProperty("disabled", false);
    expect(getReviewComments(THREAD)).toEqual([{ ...saved, ...quote }]);
  });
});

describe("ReviewCommentBox", () => {
  it("отмена нового пустого комментария удаляет его", async () => {
    const id = addReviewComment(THREAD, newComment());
    const comment = getReviewComments(THREAD)[0]!;
    expect(comment.id).toBe(id);
    renderSlot({ component: ReviewCommentBox }, { threadId: THREAD, comment });
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(getReviewComments(THREAD)).toEqual([]);
  });

  it("сохраняет черновик для пакетной отправки отдельным действием", async () => {
    addReviewComment(THREAD, newComment());
    renderSlot({ component: LiveCommentBoxes }, { threadId: THREAD });
    const textarea = await screen.findByRole("textbox", {
      name: "Comment on src/alpha.ts:12",
    });
    fireEvent.change(textarea, { target: { value: "Needs a guard." } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(getReviewComments(THREAD)[0]!.body).toBe("Needs a guard.");
    expect(await screen.findByText("Needs a guard.")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("отправляет с Enter только текущий комментарий и не дублирует его", async () => {
    const saved = seedComment("Keep this draft.", {
      startLine: 30,
      endLine: 30,
    });
    setReviewCommentEditing(saved.id, false);
    const id = addReviewComment(THREAD, newComment());
    const sent = vi.fn(async () => ({ delivery: "queued" }));
    renderSlot(
      { component: LiveCommentBoxes },
      { threadId: THREAD },
      {
        sdk: { threads: { send: sent } } as never,
      },
    );
    const textarea = await screen.findByRole("textbox", {
      name: "Comment on src/alpha.ts:12",
    });

    fireEvent.change(textarea, {
      target: { value: "Needs a guard.\nUse the existing check." },
    });
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(textarea, { key: "Enter", isComposing: true });
    expect(sent).not.toHaveBeenCalled();
    fireEvent.keyDown(textarea, { key: "Enter" });
    fireEvent.keyDown(textarea, { key: "Enter" });

    expect(sent).toHaveBeenCalledOnce();
    expect(sent).toHaveBeenCalledWith({
      threadId: THREAD,
      mode: "queue-if-active",
      input: [
        {
          type: "text",
          text: expect.stringContaining(
            "+const total = sum(items);\n```\nNeeds a guard.\nUse the existing check.",
          ),
          mentions: [],
        },
      ],
    });
    await waitFor(() =>
      expect(
        getReviewComments(THREAD).map((comment) => comment.id),
      ).not.toContain(id),
    );
    expect(getReviewComments(THREAD)).toEqual([saved]);
  });

  it("оставляет текст в редакторе и хранилище после ошибки отправки", async () => {
    addReviewComment(THREAD, newComment());
    const send = vi.fn(async () => {
      throw new Error("Thread temporarily unavailable");
    });
    renderSlot(
      { component: LiveCommentBoxes },
      { threadId: THREAD },
      {
        sdk: { threads: { send } } as never,
      },
    );
    const textarea = await screen.findByRole("textbox", {
      name: "Comment on src/alpha.ts:12",
    });

    fireEvent.change(textarea, { target: { value: "Keep after failure." } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Send" }).hasAttribute("disabled"),
      ).toBe(false),
    );
    expect(send).toHaveBeenCalledOnce();
    expect(textarea).toHaveProperty("value", "Keep after failure.");
    expect(getReviewComments(THREAD)[0]?.body).toBe("Keep after failure.");
  });
});

describe("DiffReviewBar", () => {
  function renderBar(send: (args: unknown) => Promise<unknown>) {
    return renderSlot(
      { component: DiffReviewBar },
      { threadId: THREAD, environmentId: "env-review" },
      {
        sdk: { threads: { send } } as never,
        context: { projectId: "proj-review", threadId: THREAD },
      },
    );
  }

  function renderEditors(
    send: (args: unknown) => Promise<unknown>,
    language: "en" | "ru" = "en",
  ) {
    function Review() {
      return (
        <DiffLanguageContext.Provider value={language}>
          <LiveCommentBoxes threadId={THREAD} />
          <DiffReviewBar threadId={THREAD} environmentId={null} />
        </DiffLanguageContext.Provider>
      );
    }
    return renderSlot(
      { component: Review },
      {},
      { sdk: { threads: { send } } as never },
    );
  }

  it.each([
    ["ru", "Комментарии (2)", "Отправить в тред"],
    ["en", "2 comments", "Send to thread"],
  ] as const)(
    "включает в общую отправку открытые правки и новый текст, пропускает стёртый (%s)",
    async (language, count, label) => {
      const first = seedComment("Прежний текст");
      const second = seedComment("", { path: "beta.ts" });
      const third = seedComment("Убрать", { path: "gamma.ts" });
      const send = vi.fn(async () => ({ delivery: "queued" }));
      renderEditors(send, language);
      const [edited, added, cleared] = screen.getAllByRole("textbox");
      fireEvent.change(edited, { target: { value: "Поправка" } });
      fireEvent.change(added, { target: { value: "Добавление" } });
      fireEvent.change(cleared, { target: { value: "  " } });
      expect(screen.getByText(count)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: label }));
      expect(send).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          input: [
            {
              type: "text",
              text: formatReviewMessage([
                { ...first, body: "Поправка" },
                { ...second, body: "Добавление" },
              ]),
              mentions: [],
            },
          ],
        }),
      );
      await waitFor(() => expect(getReviewComments(THREAD)).toEqual([third]));
      expect(screen.getByRole("textbox")).toHaveProperty("value", "  ");
      expect(screen.queryByRole("button", { name: label })).toBeNull();
      fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
      expect(screen.getByText(third.body)).toBeTruthy();
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
    },
  );

  it.each(["успех", "ошибка"])(
    "сохраняет правки за время запроса и удаляет только доставленные версии (%s)",
    async (outcome) => {
      const first = seedComment("Первая версия");
      const second = seedComment("Вторая версия", { path: "beta.ts" });
      const third = seedComment("Без правок", { path: "gamma.ts" });
      let settle = () => {};
      const send = vi.fn(
        () =>
          new Promise((resolve, reject) => {
            settle = () =>
              outcome === "успех"
                ? resolve({ delivery: "sent" })
                : reject(new Error("Unavailable"));
          }),
      );
      renderEditors(send);
      const editor = screen.getAllByRole("textbox")[0];
      fireEvent.change(editor, { target: { value: "В отправке" } });
      fireEvent.click(screen.getByRole("button", { name: "Send to thread" }));
      expect(editor).toHaveProperty("readOnly", false);
      fireEvent.change(editor, { target: { value: "Новая правка" } });
      fireEvent.keyDown(editor, { key: "Enter" });
      expect(send).toHaveBeenCalledOnce();
      act(() => updateReviewCommentBody(THREAD, second.id, "Другая правка"));
      await act(async () => settle());
      expect(editor).toHaveProperty("value", "Новая правка");
      expect(
        screen.getByText(outcome === "успех" ? "2 comments" : "3 comments"),
      ).toBeTruthy();
      cleanup();
      simulateReload();
      expect(getReviewComments(THREAD)).toEqual([
        { ...first, body: "Новая правка" },
        { ...second, body: "Другая правка" },
        ...(outcome === "успех" ? [] : [third]),
      ]);
    },
  );

  it("отмена восстанавливает сохранённый текст и удаляет новый комментарий из пакета", async () => {
    const saved = seedComment("Сохранённый текст");
    seedComment("", { path: "beta.ts" });
    const rendered = renderEditors(vi.fn());
    const [existing, added] = screen.getAllByRole("textbox");
    fireEvent.change(existing, { target: { value: "Отменить" } });
    fireEvent.change(added, { target: { value: "Удалить" } });
    fireEvent.keyDown(added, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(getReviewComments(THREAD)).toEqual([saved]);
    fireEvent.click(screen.getByRole("button", { name: /Edit comment/ }));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "В новый тред" },
    });
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "More review actions" }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Send to new thread" }),
    );
    expect(rendered.navigateCalls).toContainEqual({
      method: "toCompose",
      options: expect.objectContaining({
        initialPrompt: formatReviewMessage([
          { ...saved, body: "В новый тред" },
        ]),
      }),
    });
    expect(getReviewComments(THREAD)).toEqual([]);
  });

  it("ничего не показывает без комментариев", () => {
    const { container } = renderBar(vi.fn());
    expect(container.textContent).toBe("");
  });

  it("отправляет одно сообщение в режиме queue-if-active и очищает черновики", async () => {
    const comment = seedComment("Rename this to subtotal.");
    const send = vi.fn(async () => ({
      ok: true,
      delivery: "queued",
      queuedMessage: {},
    }));
    renderBar(send);
    expect(screen.getByText("1 comment")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send to thread" }));
    await waitFor(() => expect(getReviewComments(THREAD)).toEqual([]));
    expect(send).toHaveBeenCalledWith({
      threadId: THREAD,
      mode: "queue-if-active",
      input: [
        { type: "text", text: formatReviewMessage([comment]), mentions: [] },
      ],
    });
  });

  it("не считает и не отправляет пустой комментарий в редакторе", async () => {
    seedComment("Ready");
    addReviewComment(THREAD, newComment({ startLine: 30, endLine: 30 }));
    const send = vi.fn(async () => ({
      ok: true,
      delivery: "sent",
      messageSequence: 1,
    }));
    renderBar(send);
    expect(screen.getByText("1 comment")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send to thread" }));
    await waitFor(() => expect(getReviewComments(THREAD)).toHaveLength(1));
    expect(getReviewComments(THREAD)[0]!.body).toBe("");
  });

  it("оставляет черновики, если отправка не удалась", async () => {
    seedComment("Keep after failure");
    const send = vi.fn(async () => {
      throw new Error("Thread is archived");
    });
    renderBar(send);
    fireEvent.click(screen.getByRole("button", { name: "Send to thread" }));
    await waitFor(() => expect(send).toHaveBeenCalled());
    await act(async () => {});
    expect(getReviewComments(THREAD)).toHaveLength(1);
    expect(
      (
        screen.getByRole("button", {
          name: "Send to thread",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it("«Send to new thread» открывает новый тред с текстом ревью в том же окружении", async () => {
    const comment = seedComment("Split this function.");
    const rendered = renderBar(vi.fn());
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "More review actions" }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Send to new thread" }),
    );
    expect(rendered.navigateCalls).toContainEqual({
      method: "toCompose",
      options: {
        projectId: "proj-review",
        environmentId: "env-review",
        initialPrompt: formatReviewMessage([comment]),
        focusPrompt: true,
      },
    });
    expect(getReviewComments(THREAD)).toEqual([]);
  });
});
