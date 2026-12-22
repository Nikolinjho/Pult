// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { makeThreadQueuedMessage } from "@pult/test-helpers/domain-fixtures";
import { CompactViewportOverrideProvider } from "@pult/shared-ui/hooks/use-compact-viewport";
import { LanguageContext } from "@/lib/i18n";
import { backgroundCommandRow } from "@/test/fixtures/thread-timeline-rows";
import { QueuedMessagesList } from "./QueuedMessagesList";
import { ThreadBackgroundCommandsCard } from "./ThreadBackgroundCommandsCard";
import { ThreadPromptContextBanner } from "./ThreadPromptContextBanner";
import { ThreadTodoCard } from "./ThreadTodoCard";

const noop = () => {};

function renderRussian(children: ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <LanguageContext.Provider value="ru">
          {children}
        </LanguageContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function contextBanner(
  props: Pick<
    Parameters<typeof ThreadPromptContextBanner>[0],
    "archivedSection" | "environmentGoneSection"
  >,
) {
  return (
    <ThreadPromptContextBanner
      input={{ threadId: "thr_1", projectId: "proj_1", environment: null }}
      core={{ parentThread: null, continuation: null }}
      expandedSegment={null}
      onToggleSegment={noop}
      {...props}
    />
  );
}

afterEach(cleanup);

describe("баннеры над полем ввода на русском", () => {
  it("показывает список задач и сохраняет текст агента", () => {
    renderRussian(
      <ThreadTodoCard
        pendingTodos={{
          sourceSeq: 1,
          updatedAt: 1,
          items: [
            { id: "1", text: "Check orbit", status: "completed" },
            { id: "2", text: "Launch probe", status: "in_progress" },
          ],
        }}
        isExpanded
        onToggle={noop}
      />,
    );
    expect(screen.getByRole("region", { name: "Список задач" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Свернуть список задач" }),
    ).toBeTruthy();
    expect(screen.getByText("Launch probe")).toBeTruthy();
  });

  it("подписывает очередь и действия с сообщением", () => {
    renderRussian(
      <QueuedMessagesList
        attachedToComposer
        expanded
        sendAction="send-now"
        threadStatus="active"
        queuedMessages={[
          makeThreadQueuedMessage({
            id: "q_1",
            threadId: "thr_1",
            content: [{ type: "text", text: "Scan orbit", mentions: [] }],
          }),
        ]}
        sendDisabled={false}
        actionDisabled={false}
        processingMessageId={null}
        processingAction={null}
        onSend={noop}
        onReorder={noop}
        onSetGroupBoundary={noop}
        onEdit={noop}
        onChangeSendTime={async () => {}}
        onDelete={noop}
        onExpandedChange={noop}
      />,
    );
    expect(
      screen.getByRole("button", {
        name: "Отправить сообщение 1 из очереди сейчас",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Удалить сообщение 1 из очереди" }),
    ).toBeTruthy();
    expect(screen.getByText("Очередь")).toBeTruthy();
    expect(
      screen.getByText(/Чтобы взять сообщение, нажми пробел/u),
    ).toBeTruthy();
    expect(screen.getByText("Scan orbit")).toBeTruthy();
  });

  it("склоняет число фоновых команд", () => {
    const commands = ["one", "two"].map((id) =>
      backgroundCommandRow({ id, description: `Watch ${id}` }),
    );
    renderRussian(
      <CompactViewportOverrideProvider isCompactViewport>
        <ThreadBackgroundCommandsCard
          commands={commands}
          isExpanded
          onToggle={noop}
        />
      </CompactViewportOverrideProvider>,
    );
    expect(
      screen.getByRole("button", { name: "Свернуть фоновые команды" }),
    ).toBeTruthy();
    expect(document.body.textContent).toContain("Работают 2 фоновые команды");
    expect(document.body.textContent).toContain("Watch two");
  });

  it("называет состояние треда", () => {
    const { unmount } = renderRussian(
      contextBanner({
        archivedSection: { archivedAt: 1 },
        environmentGoneSection: null,
      }),
    );
    expect(screen.getByText("Тред в архиве")).toBeTruthy();
    unmount();
    renderRussian(
      contextBanner({
        archivedSection: null,
        environmentGoneSection: { status: "destroyed" },
      }),
    );
    expect(screen.getByText("Environment недоступен")).toBeTruthy();
  });
});
