// @vitest-environment jsdom
import { renderSlot } from "@pult/plugin-sdk/testing/app";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ComposerLanguage } from "./language";
import { FailedAttachmentUploads } from "./FailedAttachmentUploads";
import { ComposerFollowUpBehaviorSwitch } from "./ComposerFollowUpBehaviorSwitch";
import { PromptBoxActionsMenu } from "./PromptBoxActionsMenu";

afterEach(cleanup);

it.each([
  ["ru", "Повторить", "Заменить", "Убрать", "4 из 6", "640 КБ"],
  ["en", "Retry", "Replace", "Remove", "4 of 6", "640 KB"],
] as const)(
  "переводит счётчик, действия и размеры вложений (%s)",
  async (language, retry, replace, remove, count, size) => {
    const onRecover = vi.fn().mockResolvedValue([{ name: "a.txt" }]);
    const discard = vi.fn();
    renderSlot(
      {
        component: () => (
          <ComposerLanguage>
            <FailedAttachmentUploads
              uploads={[
                {
                  id: "a",
                  file: new File([new Uint8Array(640 * 1024)], "a.txt"),
                  reason: "503",
                  recovery: { kind: "retry", run: vi.fn() },
                  remove: discard,
                },
                {
                  id: "b",
                  file: new File(["b"], "b.txt"),
                  reason: "413",
                  recovery: { kind: "replace", run: vi.fn() },
                  remove: vi.fn(),
                },
              ]}
              attached={4}
              pending={0}
              disabled={false}
              onRecover={onRecover}
            />
          </ComposerLanguage>
        ),
      },
      {},
      {
        pluginId: "pult--composer",
        uiPreferences: { "appearance.language": language },
      },
    );
    expect(screen.getByText(count)).toBeTruthy();
    expect(screen.getByText(size)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: replace + " b.txt" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: retry + " a.txt" }));
    expect(onRecover.mock.calls[0]![0].id).toBe("a");
    expect(
      await screen.findByText(
        language === "ru" ? "Файл a.txt загружен" : "a.txt uploaded",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: remove + " a.txt" }));
    expect(discard).toHaveBeenCalledOnce();
    expect(
      screen.getByText(
        language === "ru"
          ? "Файл a.txt убран из черновика"
          : "a.txt removed from draft",
      ),
    ).toBeTruthy();
  },
);

it.each([
  [
    "ru",
    "Пока агент работает: В очередь",
    "Уточнить",
    "Действия с сообщением",
    "Прикрепить файлы",
  ],
  [
    "en",
    "While the agent works: Queue",
    "Steer",
    "Prompt actions",
    "Attach files",
  ],
] as const)(
  "переводит меню и сохраняет команды отправки и прикрепления файлов (%s)",
  async (language, trigger, steer, actions, attach) => {
    const set = vi.fn();
    const onAttach = vi.fn();
    renderSlot(
      {
        component: () => (
          <ComposerLanguage>
            <ComposerFollowUpBehaviorSwitch
              behavior={{ value: "queue", defaultValue: "queue", set }}
              disabled={false}
            />
            <PromptBoxActionsMenu onAttach={onAttach} onAction={vi.fn()} />
          </ComposerLanguage>
        ),
      },
      {},
      {
        pluginId: "pult--composer",
        uiPreferences: { "appearance.language": language },
      },
    );
    fireEvent.keyDown(screen.getByRole("button", { name: trigger }), {
      key: "Enter",
    });
    fireEvent.click(await screen.findByText(steer));
    expect(set).toHaveBeenCalledWith("steer");
    fireEvent.keyDown(screen.getByRole("button", { name: actions }), {
      key: "Enter",
    });
    fireEvent.click(await screen.findByText(attach));
    expect(onAttach).toHaveBeenCalledTimes(1);
  },
);
