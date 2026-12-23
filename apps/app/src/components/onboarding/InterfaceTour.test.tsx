// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { AppCommandProvider } from "@/components/commands/AppCommandProvider";
import { BackToAppCommandHandler } from "@/components/layout/BackToAppCommandHandler";
import { InterfaceTourButton, StartInterfaceTour } from "./InterfaceTourButton";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { CompactViewportOverrideProvider } from "@pult/shared-ui/hooks/use-compact-viewport";
import { LanguageContext } from "@/lib/i18n";
import { ProjectSelector } from "@/components/pickers/ProjectSelector";
import { TabPill } from "@/components/ui/tab-pill";
import { InterfaceTour } from "./InterfaceTour";
import { tourCardPlacement } from "./interface-tour-targets";

vi.mock("@/hooks/queries/system-queries", async (load) => ({
  ...(await load<typeof import("@/hooks/queries/system-queries")>()),
  useSystemConfig: () => ({ data: undefined }),
}));
vi.mock("@/hooks/usePluginCommandBindings", () => ({
  usePluginCommandBindings: () => ({ keybindings: [], defaults: [] }),
}));

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return new DOMRect(Number(this.dataset.x ?? 20), 30, 120, 32);
    },
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function highlight() {
  const marker = document.querySelector<HTMLElement>("[data-tour-highlight]");
  if (!marker) throw new Error("Нет подсветки");
  return marker;
}

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

describe("Тур по интерфейсу", () => {
  it("выходит из настроек к черновику, проходит шаги и не запускает действия за подсветкой", async () => {
    const action = vi.fn();
    const close = vi.fn();
    render(
      <LanguageContext.Provider value="ru">
        <MemoryRouter initialEntries={["/settings"]}>
          <Routes>
            <Route path="/settings" element={<p>Настройки</p>} />
            <Route
              path="/"
              element={
                <main>
                  <div data-sidebar-header-slot="">
                    <div data-pult-plugin="navigation">
                      <button type="button" onClick={action}>
                        Новый тред
                      </button>
                    </div>
                  </div>
                  <div data-app-composer-role="primary">
                    <button
                      type="button"
                      data-promptbox-model-control=""
                      onClick={action}
                    />
                    <div data-composer-box="" data-x="250">
                      <input defaultValue="Черновик" onKeyDown={action} />
                      <button type="button" onClick={action}>
                        Отправить
                      </button>
                    </div>
                    <div data-new-thread-footer="">
                      <ProjectSelector
                        value={null}
                        projects={[]}
                        allowNoProject
                        onChange={action}
                      />
                    </div>
                  </div>
                  <div data-sidebar-thread-list-layout="" />
                  <button
                    type="button"
                    data-workspace-panel-toggle=""
                    aria-expanded="false"
                    onClick={action}
                  />
                </main>
              }
            />
          </Routes>
          <InterfaceTour onClose={close} />
        </MemoryRouter>
      </LanguageContext.Provider>,
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Тур по интерфейсу",
    });
    expect(screen.queryByText("Настройки")).toBeNull();
    expect(screen.getByText("Шаг 1 из 6")).toBeTruthy();
    expect(highlight().dataset.tourHighlight).toBe("start");
    fireEvent.click(highlight());
    expect(highlight().dataset.tourHighlight).toBe("project");
    click("Назад");
    expect(highlight().dataset.tourHighlight).toBe("start");
    fireEvent.keyDown(dialog, { key: "ArrowRight" });
    click("Далее");
    expect(highlight().dataset.tourHighlight).toBe("prompt");
    expect(highlight().style.left).toBe("250px");
    screen.getByDisplayValue("Черновик").focus();
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(dialog, { key: "Enter", keyCode: 229 });
    expect(highlight().dataset.tourHighlight).toBe("prompt");
    fireEvent.keyDown(dialog, { key: "Enter" });
    expect(highlight().dataset.tourHighlight).toBe("model");
    click("Далее");
    expect(highlight().dataset.tourHighlight).toBe("threads");
    click("Далее");
    expect(screen.getByText(/изменённых строк/)).toBeTruthy();
    click("Готово");
    expect(close).toHaveBeenCalledExactlyOnceWith("finished");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByDisplayValue("Черновик")).toBeTruthy();
    expect(action).not.toHaveBeenCalled();
  });

  it("повтор из настроек возвращает к текущему треду и показывает и MR, и плагины", async () => {
    function Workspace() {
      const [open, setOpen] = useState(false);
      return (
        <AppCommandProvider>
          <Routes>
            <Route
              path="/settings"
              element={
                <StartInterfaceTour.Provider value={() => setOpen(true)}>
                  <BackToAppCommandHandler routePath="/threads/thr_sample" />
                  <InterfaceTourButton />
                </StartInterfaceTour.Provider>
              }
            />
            <Route
              path="/threads/:threadId"
              element={
                <main>
                  <div data-app-composer-role="primary">
                    <div data-follow-up-composer="">
                      <div data-composer-box="" />
                    </div>
                  </div>
                  <div data-nav-rail-item="pult--mr-dashboard/mr-dashboard">
                    <button type="button">MR</button>
                  </div>
                  <div data-nav-rail-item="__bb__/extensions">
                    <button type="button">Plugins</button>
                  </div>
                </main>
              }
            />
            <Route path="/" element={<p>Новый тред</p>} />
          </Routes>
          {open && <InterfaceTour onClose={() => setOpen(false)} />}
        </AppCommandProvider>
      );
    }
    render(
      <MemoryRouter initialEntries={["/settings"]}>
        <Workspace />
      </MemoryRouter>,
    );
    click("Take the interface tour");
    await screen.findByText("Continue the conversation");
    expect(highlight().dataset.tourHighlight).toBe("followUp");
    click("Next");
    expect(highlight().dataset.tourHighlight).toBe("mr");
    click("Next");
    expect(highlight().dataset.tourHighlight).toBe("plugins");
    click("Finish");
    expect(screen.queryByRole("dialog")).toBeNull();
    screen.getByText("MR");
  });

  it("находит открытый тред, MR и вкладки инструментов, исключая скрытые и отключённые элементы", async () => {
    const close = vi.fn();
    const select = vi.fn();
    const { container } = render(
      <MemoryRouter initialEntries={["/threads/thr_sample"]}>
        <div data-split-pane-id="other" data-focused="false">
          <div data-app-composer-role="primary">
            <div data-composer-box="" />
          </div>
        </div>
        <div data-app-composer-role="primary">
          <div data-follow-up-composer="">
            <div data-composer-box="" />
          </div>
          <button type="button" data-promptbox-model-control="" disabled />
        </div>
        <div inert>
          <div data-sidebar-thread-list-layout="" />
        </div>
        <div data-nav-rail-item="pult--mr-dashboard/mr-dashboard">
          <button type="button" onClick={select} />
        </div>
        {["pult--git/diff", "pult--files/files"].map((id) => (
          <TabPill
            key={id}
            label={id}
            title={id}
            isActive={false}
            onSelect={select}
            closeAction={null}
            leadingVisual={<span data-thread-plugin-tab={id} />}
          />
        ))}
        <button type="button" data-panel-new-tab="" />
        <InterfaceTour onClose={close} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Step 1 of 4")).toBeTruthy();
    expect(highlight().dataset.tourHighlight).toBe("followUp");
    click("Next");
    expect(highlight().dataset.tourHighlight).toBe("mr");
    click("Next");
    expect(highlight().dataset.tourHighlight).toBe("diff");
    container
      .querySelector('[data-thread-plugin-tab="pult--git/diff"]')
      ?.remove();
    await waitFor(() =>
      expect(highlight().dataset.tourHighlight).toBe("files"),
    );
    click("Back");
    expect(highlight().dataset.tourHighlight).toBe("mr");
    click("Skip");
    expect(close).toHaveBeenCalledExactlyOnceWith("closed");
    expect(select).not.toHaveBeenCalled();
  });

  it("на узком экране ждёт загрузки, отслеживает перемещение и возвращает фокус после Escape", async () => {
    const close = vi.fn();
    const button = document.createElement("button");
    const { container, rerender } = render(
      <MemoryRouter>
        <div />
      </MemoryRouter>,
    );
    container.append(button);
    button.focus();
    rerender(
      <MemoryRouter>
        <CompactViewportOverrideProvider isCompactViewport>
          <div hidden data-sidebar-navigation-item="__bb__/new-thread">
            <button type="button" />
          </div>
          <div
            aria-hidden="true"
            data-nav-rail-item="pult--mr-dashboard/mr-dashboard"
          >
            <button type="button" />
          </div>
          <div data-app-composer-role="primary">
            <div data-composer-box="">
              <div data-composer-placeholder="crashed" />
            </div>
          </div>
          <button type="button" data-sidebar="trigger" aria-expanded="false" />
          <InterfaceTour onClose={close} />
        </CompactViewportOverrideProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Finding controls…")).toBeTruthy();
    expect(container.hasAttribute("inert")).toBe(false);
    expect(container.hasAttribute("aria-hidden")).toBe(false);
    await screen.findByText("Open the sidebar");
    expect(screen.getByText("Step 1 of 1")).toBeTruthy();
    const trigger = container.querySelector('[data-sidebar="trigger"]');
    trigger?.setAttribute("data-x", "60");
    fireEvent.scroll(document);
    await waitFor(() => expect(highlight().style.left).toBe("60px"));
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Close tour" }),
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(close).toHaveBeenCalledExactlyOnceWith("closed");
    expect(document.activeElement).toBe(button);
  });

  it("после базового тура предлагает новые возможности и показывает их на экране нового треда", async () => {
    const action = vi.fn();
    const close = vi.fn();
    render(
      <LanguageContext.Provider value="ru">
        <MemoryRouter initialEntries={["/threads/thr_sample"]}>
          <Routes>
            <Route
              path="/threads/:threadId"
              element={
                <div data-app-composer-role="primary">
                  <div data-follow-up-composer="">
                    <div data-composer-box="" />
                  </div>
                </div>
              }
            />
            <Route
              path="/"
              element={
                <main>
                  <div data-app-composer-role="primary">
                    <div data-composer-box="">
                      <button type="button" onClick={action}>
                        <span data-icon="Plus" />
                      </button>
                    </div>
                    <div data-new-thread-footer="">
                      <button
                        type="button"
                        data-promptbox-environment-control=""
                        onClick={action}
                      />
                      <span data-promptbox-permission-control="">
                        <button type="button" onClick={action} />
                      </span>
                    </div>
                  </div>
                  <div data-nav-rail-item="__bb__/automations">
                    <button type="button" onClick={action} />
                  </div>
                  <div data-nav-rail-item="pult-guide/features">
                    <button type="button" onClick={action} />
                  </div>
                  <div data-footer-item="builtin:mobile">
                    <a href="/settings/mobile">iPhone</a>
                  </div>
                  <button
                    type="button"
                    data-nav-rail-settings=""
                    onClick={action}
                  />
                </main>
              }
            />
          </Routes>
          <InterfaceTour onClose={close} />
        </MemoryRouter>
      </LanguageContext.Provider>,
    );
    await screen.findByText("Продолжи разговор");
    click("Что нового");
    await screen.findByRole("dialog", { name: "Новые возможности" });
    const seen: (string | undefined)[] = [];
    for (let step = 1; step <= 7; step += 1) {
      await screen.findByText(`Шаг ${step} из 7`);
      seen.push(highlight().dataset.tourHighlight);
      expect(screen.queryByRole("button", { name: "Что нового" })).toBeNull();
      if (step < 7) click("Далее");
    }
    expect(seen).toEqual([
      "environment",
      "permissions",
      "actions",
      "automations",
      "phone",
      "limits",
      "features",
    ]);
    expect(close).not.toHaveBeenCalled();
    click("Готово");
    expect(close).toHaveBeenCalledExactlyOnceWith("finished");
    expect(action).not.toHaveBeenCalled();
  });

  it.each([
    ["без проекта подсвечивает выбор проекта", false, "20px"],
    ["в проекте подсвечивает выбор worktree", true, "250px"],
  ])("на шаге про worktree %s", async (_, hasEnvironment, left) => {
    render(
      <MemoryRouter>
        <div data-app-composer-role="primary">
          <div data-new-thread-footer="">
            <button type="button" data-promptbox-project-control="" />
            {hasEnvironment && (
              <button
                type="button"
                data-promptbox-environment-control=""
                data-x="250"
              />
            )}
          </div>
        </div>
        <InterfaceTour initialTour="features" onClose={vi.fn()} />
      </MemoryRouter>,
    );
    await screen.findByText("Keep tasks apart");
    expect(highlight().style.left).toBe(left);
  });

  it("при скрытой боковой панели рассказывает, что в ней найти", async () => {
    render(
      <MemoryRouter>
        <div data-app-composer-role="primary" />
        <button type="button" data-sidebar="trigger" aria-expanded="false" />
        <InterfaceTour initialTour="features" onClose={vi.fn()} />
      </MemoryRouter>,
    );
    await screen.findByText("Find more in the sidebar");
    expect(screen.getByText("Step 1 of 1")).toBeTruthy();
  });

  it("позволяет закрыть тур без целей и находит появившиеся позже элементы", async () => {
    vi.useFakeTimers();
    const close = vi.fn();
    const { container } = render(
      <MemoryRouter>
        <InterfaceTour onClose={close} />
      </MemoryRouter>,
    );
    await act(() => vi.advanceTimersByTime(3000));
    expect(screen.getByText("No controls are visible here")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Finish" })).toBeTruthy();
    const button = document.createElement("button");
    button.dataset.panelNewTab = "";
    container.append(button);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByText("Open another tool")).toBeTruthy();
    click("Finish");
    expect(close).toHaveBeenCalledOnce();
  });

  it("оставляет место для цели сверху или снизу на телефоне и рядом с высокой боковой панелью", () => {
    expect(
      tourCardPlacement(
        { top: 12, bottom: 60, left: 10, right: 100 },
        320,
        568,
      ),
    ).toMatchObject({ top: 60 });
    expect(
      tourCardPlacement(
        { top: 485, bottom: 530, left: 10, right: 100 },
        320,
        568,
      ),
    ).toMatchObject({ bottom: 83 });
    expect(
      tourCardPlacement(
        { top: 50, bottom: 700, left: 40, right: 300 },
        1200,
        750,
      ),
    ).toMatchObject({ left: 300 });
  });
});
