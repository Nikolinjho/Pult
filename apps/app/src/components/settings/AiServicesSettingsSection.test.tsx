// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SystemAiServicesResponse } from "@pult/server-contract";
import { createDeferredPromise } from "@pult/test-helpers";
import { LanguageContext } from "@/lib/i18n";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import {
  AiServicesSettingsSection,
  automaticServiceFor,
} from "./AiServicesSettingsSection";

const VIEW: SystemAiServicesResponse = {
  selections: {
    "thread-title": { mode: "automatic" },
    "commit-message": {
      mode: "service",
      pluginId: "my-openrouter",
      serviceId: "openrouter-helper",
    },
    voice: { mode: "service", pluginId: "gone-plugin", serviceId: "gone" },
    "history-search": { mode: "off" },
  },
  services: [
    {
      id: "codex",
      displayName: "Codex",
      pluginId: "provider-codex",
      tasks: ["thread-title", "commit-message", "voice"],
      automaticRank: 2,
      status: { ready: false, message: "Run `codex login` to sign in" },
    },
    {
      id: "pult",
      displayName: "Pult cloud",
      pluginId: "pult-ai",
      tasks: ["thread-title", "commit-message"],
      automaticRank: 0,
      status: { ready: true },
    },
    {
      id: "openrouter-helper",
      displayName: "OpenRouter",
      pluginId: "my-openrouter",
      tasks: ["thread-title", "commit-message"],
      automaticRank: 1,
      status: { ready: true },
    },
  ],
};

interface RecordedRequest {
  url: string;
  method: string;
  body: string;
}

const TEST_SUCCESS = (): Response =>
  Response.json({
    ok: true,
    pluginId: "pult-ai",
    serviceId: "pult",
    displayName: "Pult cloud",
    text: "Add a dark mode toggle",
    durationMs: 412,
  });

function stubFetch(
  testResponse: () => Response = TEST_SUCCESS,
): RecordedRequest[] {
  const requests: RecordedRequest[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request =
        input instanceof Request
          ? input
          : new Request(new URL(String(input), "http://pult.test"), init);
      const url = new URL(request.url).pathname;
      const text = await request.text();
      requests.push({ url, method: request.method, body: text });
      if (url === "/api/v1/system/ai-services/selection") {
        const body = JSON.parse(text);
        return Response.json({
          ...VIEW,
          selections: { ...VIEW.selections, [body.task]: body.selection },
        });
      }
      if (url === "/api/v1/system/ai-services/test") {
        return testResponse();
      }
      return Response.json(VIEW);
    }),
  );
  return requests;
}

const SECTION_PROPS = {
  threadTitleInstructions: "",
  threadTitleInstructionsDisabled: false,
  onThreadTitleInstructionsChange: () => undefined,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AiServicesSettingsSection", () => {
  it("resolves Automatic to the first ready compatible service", () => {
    expect(automaticServiceFor(VIEW, "thread-title")?.id).toBe("pult");
    expect(automaticServiceFor(VIEW, "voice")).toBeNull();
  });

  it("shows each task's choice, including a selection whose plugin is gone", async () => {
    stubFetch();
    const { wrapper } = createQueryClientTestHarness();
    render(<AiServicesSettingsSection {...SECTION_PROPS} />, { wrapper });

    const titles = await screen.findByRole("button", {
      name: /^Thread titles: /u,
    });
    await vi.waitFor(() => expect(titles.textContent).toContain("Automatic"));
    expect(
      screen.getByRole("button", { name: /^Commit messages: /u }).textContent,
    ).toContain("OpenRouter");
    expect(
      screen.getByRole("button", { name: /^Voice input: /u }).textContent,
    ).toContain("Unavailable plugin");
    expect(screen.getByText(/Using Pult cloud\./u)).toBeTruthy();
  });

  it("offers only services that handle the task and saves the choice", async () => {
    const requests = stubFetch();
    const { wrapper } = createQueryClientTestHarness();
    render(<AiServicesSettingsSection {...SECTION_PROPS} />, { wrapper });

    const trigger = await screen.findByRole("button", {
      name: /^Voice input: /u,
    });
    await vi.waitFor(() =>
      expect(trigger.textContent).toContain("Unavailable plugin"),
    );
    fireEvent.pointerDown(trigger, { button: 0 });
    expect(
      await screen.findByRole("menuitemradio", { name: /^Codex/u }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("menuitemradio", { name: /^Pult cloud/u }),
    ).toBeNull();
    expect(
      screen.queryByRole("menuitemradio", { name: /^OpenRouter/u }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("menuitemradio", { name: /^Off/u }));

    await vi.waitFor(() => {
      const put = requests.find(
        (request) => request.url === "/api/v1/system/ai-services/selection",
      );
      expect(JSON.parse(put?.body ?? "null")).toEqual({
        task: "voice",
        selection: { mode: "off" },
      });
    });
    await vi.waitFor(() => expect(trigger.textContent).toContain("Off"));
  });

  it("runs a test and shows the reply", async () => {
    stubFetch();
    const { wrapper } = createQueryClientTestHarness();
    render(<AiServicesSettingsSection {...SECTION_PROPS} />, { wrapper });

    fireEvent.click(
      await screen.findByRole("button", { name: "Test thread titles" }),
    );
    expect(
      await screen.findByText(
        /Test: “Add a dark mode toggle” from Pult cloud in 412 ms\./u,
      ),
    ).toBeTruthy();
  });

  it("shows why a test failed when the service could not answer", async () => {
    stubFetch(() =>
      Response.json({
        ok: false,
        message: "Codex: Run `codex login` to sign in",
        durationMs: 3,
      }),
    );
    const { wrapper } = createQueryClientTestHarness();
    render(<AiServicesSettingsSection {...SECTION_PROPS} />, { wrapper });

    fireEvent.click(
      await screen.findByRole("button", { name: "Test commit messages" }),
    );
    expect(
      await screen.findByText(
        /Test failed: Codex: Run `codex login` to sign in/u,
      ),
    ).toBeTruthy();
  });

  it("shows the error when the test request itself fails", async () => {
    stubFetch(() =>
      Response.json(
        { code: "internal_error", message: "The sample prompt is empty" },
        { status: 500 },
      ),
    );
    const { wrapper } = createQueryClientTestHarness();
    render(<AiServicesSettingsSection {...SECTION_PROPS} />, { wrapper });

    fireEvent.click(
      await screen.findByRole("button", { name: "Test thread titles" }),
    );
    expect(
      await screen.findByText(/Test failed: .*The sample prompt is empty/u),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Test thread titles" }).textContent,
    ).toBe("Test");
  });

  it("оставляет новые правила при ошибке старого запроса и повторно отправляет их по кнопке", async () => {
    stubFetch();
    const { wrapper } = createQueryClientTestHarness();
    const first = createDeferredPromise<void>();
    const onChange = vi.fn().mockReturnValueOnce(first.promise);
    const section = (value: string) => (
      <LanguageContext.Provider value="ru">
        <AiServicesSettingsSection
          {...SECTION_PROPS}
          threadTitleInstructions={value}
          onThreadTitleInstructionsChange={onChange}
        />
      </LanguageContext.Provider>
    );
    const { rerender } = render(section("Старые правила"), { wrapper });
    const field = screen.getByRole("textbox", {
      name: "Правила для названий тредов",
    });
    fireEvent.change(field, { target: { value: "Тема" } });
    fireEvent.blur(field);
    expect(onChange).toHaveBeenCalledExactlyOnceWith("Тема");
    fireEvent.change(field, { target: { value: "Тема и задача" } });
    rerender(section("Тема"));
    expect(screen.getByDisplayValue("Тема и задача")).toBe(field);

    first.reject(new Error("503"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Не удалось сохранить настройку.");
    rerender(section("Старые правила"));
    expect(field.getAttribute("aria-describedby")).toBe(alert.id);
    expect(screen.getByDisplayValue("Тема и задача")).toBe(field);
    fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
    expect(onChange).toHaveBeenNthCalledWith(2, "Тема и задача");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("сохраняет правила в поле после ошибки и убирает сообщение при отмене", async () => {
    stubFetch();
    const { wrapper } = createQueryClientTestHarness();
    render(
      <AiServicesSettingsSection
        {...SECTION_PROPS}
        onThreadTitleInstructionsChange={vi
          .fn()
          .mockRejectedValue(new Error("503"))}
      />,
      { wrapper },
    );
    const field = screen.getByRole("textbox", { name: "Thread title rules" });
    fireEvent.change(field, { target: { value: "Коротко" } });
    fireEvent.blur(field);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Could not save this setting.",
    );
    expect(screen.getByDisplayValue("Коротко")).toBe(field);
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(field.hasAttribute("aria-describedby")).toBe(false);
  });

  it("saves thread title rules on blur and resets them on Escape", async () => {
    stubFetch();
    const onThreadTitleInstructionsChange = vi.fn();
    const { wrapper } = createQueryClientTestHarness();
    render(
      <AiServicesSettingsSection
        {...SECTION_PROPS}
        threadTitleInstructions="old rules"
        onThreadTitleInstructionsChange={onThreadTitleInstructionsChange}
      />,
      { wrapper },
    );

    const rules = screen.getByRole("textbox", { name: "Thread title rules" });
    fireEvent.change(rules, { target: { value: "draft" } });
    fireEvent.keyDown(rules, { key: "Escape" });
    expect((rules as HTMLTextAreaElement).value).toBe("old rules");

    fireEvent.change(rules, { target: { value: "<project> · <task>" } });
    fireEvent.blur(rules);
    expect(onThreadTitleInstructionsChange).toHaveBeenCalledWith(
      "<project> · <task>",
    );

    fireEvent.change(rules, { target: { value: "x".repeat(2001) } });
    fireEvent.blur(rules);
    expect(onThreadTitleInstructionsChange).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toContain("2000");
  });
});

describe("Сервисы ИИ на русском", () => {
  it("переводит раздел, описания задач и кнопку проверки", async () => {
    stubFetch();
    const { wrapper } = createQueryClientTestHarness();
    render(
      <LanguageContext.Provider value="ru">
        <AiServicesSettingsSection {...SECTION_PROPS} />
      </LanguageContext.Provider>,
      { wrapper },
    );
    expect(
      await screen.findByText(
        "Название ветки зависит от названия треда. Сейчас: Pult cloud.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Сервисы ИИ" })).toBeTruthy();
    expect(screen.getByText("Названия тредов")).toBeTruthy();
    expect(screen.getByText(/Плагин gone-plugin не загружен\./u)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Проверить: Названия тредов" }),
    );
    expect(
      await screen.findByText(
        /Проверка: «Add a dark mode toggle» от Pult cloud за 412 мс\./u,
      ),
    ).toBeTruthy();
  });
});
