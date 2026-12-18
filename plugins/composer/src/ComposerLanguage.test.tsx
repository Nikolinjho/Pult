// @vitest-environment jsdom
import { renderSlot } from "@pult/plugin-sdk/testing/app";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ComposerLanguage } from "./language";
import { ComposerFollowUpBehaviorSwitch } from "./ComposerFollowUpBehaviorSwitch";
import { PromptBoxActionsMenu } from "./PromptBoxActionsMenu";

afterEach(cleanup);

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
