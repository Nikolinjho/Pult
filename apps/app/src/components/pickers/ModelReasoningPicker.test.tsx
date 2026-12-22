// @vitest-environment jsdom

import { useLayoutEffect, useRef, type ReactNode } from "react";

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type {
  AvailableModel,
  InterfaceLanguage,
  ProviderInfo,
  ProviderOptionDescriptor,
  ReasoningLevel,
  ServiceTier,
} from "@pult/domain";
import { makeProviderInfo } from "@pult/test-helpers/domain-fixtures";
import type {
  SystemExecutionOptionsModelLoadError,
  SystemExecutionOptionsResponse,
  SystemProvidersQuery,
} from "@pult/server-contract";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveModelCatalogSelection } from "@/hooks/thread-creation-options/model-catalog-selection";
import { reasoningEffortsForLevels } from "@pult/domain";
import { systemExecutionOptionsQueryKey } from "@/hooks/queries/query-keys";
import { LanguageContext } from "@/lib/i18n";
import { sdk } from "@/lib/sdk";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import { registerActiveComposerCandidate } from "@/lib/active-composer";
import { expectNonmodalPicker } from "@/test/nonmodal-picker";
import { CompactViewportOverrideProvider } from "@pult/shared-ui/hooks/use-compact-viewport";
import { setPluginAssetIcons } from "@pult/shared-ui/icon-registry";
import {
  PaneContext,
  type PaneContextValue,
} from "@/views/thread-detail/PaneContext";
import {
  buildModelNavRows,
  ModelReasoningPicker,
  type ModelReasoningPickerHandoff,
} from "./ModelReasoningPicker";
import { ModelReasoningMenu } from "./ModelReasoningMenuSplit";
import type { PickerOption } from "./OptionPicker";
import type { ProviderPickerOption } from "./model-brand-prefix";
import type { ModelPickerOption } from "./model-picker-option";
import {
  buildSessionOptionMenuSections,
  type SessionOptionChoice,
  type SessionOptionMenuSection,
} from "./SessionOptionsMenu";

type CapturedCommandHandler = (invocation: {
  target: EventTarget | null;
}) => boolean;

const commandHandlers = vi.hoisted(
  () => new Map<string, CapturedCommandHandler>(),
);

vi.mock("@/lib/sdk", () => ({
  sdk: {
    system: {
      executionOptions: vi.fn(() => new Promise<never>(() => undefined)),
    },
  },
}));

vi.mock("@/components/commands/AppCommandProvider", () => ({
  useAppCommandContext: () => undefined,
  useAppCommandHandler: (command: string, handler: CapturedCommandHandler) => {
    commandHandlers.set(command, handler);
  },
  useIndexedAppCommandHandlers: (
    commands: readonly string[],
    handler: (
      index: number,
      invocation: { target: EventTarget | null },
    ) => boolean,
  ) => {
    commands.forEach((command, index) => {
      commandHandlers.set(command, (invocation) => handler(index, invocation));
    });
  },
  useAppCommandShortcut: () => null,
  useIsAppCommandModifierHeld: () => false,
}));

const providerOptions: readonly ProviderPickerOption[] = [
  { value: "codex", label: "Codex", brandPrefix: "GPT-" },
  { value: "claude-code", label: "Claude Code", brandPrefix: "Claude " },
];

const codexModels: readonly PickerOption<string>[] = [
  { value: "gpt-5.5", label: "GPT-5.5" },
];

const manyCodexModels: readonly PickerOption<string>[] = [
  { value: "gpt-5.5", label: "GPT-5.5" },
  { value: "gpt-5.2", label: "GPT-5.2" },
  { value: "gpt-4.1", label: "GPT-4.1" },
  { value: "o3", label: "o3" },
  { value: "o4-mini", label: "o4-mini" },
  { value: "sonnet-in-codex", label: "Sonnet" },
];

const reasoningOptions: readonly PickerOption<ReasoningLevel>[] = [
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

const splitPaneContext: PaneContextValue = {
  paneId: "test-pane",
  isFocused: true,
  isSplitPane: true,
  secondaryPanelHost: null,
  reservesWindowPanelToggle: false,
  onRequestClose: null,
  isMaximized: false,
  onToggleMaximize: null,
  isBoundedPane: true,
  isTopRow: true,
  ownsWindowTopLeft: true,
  navigateInPane: () => undefined,
};

function availableModel({
  value,
  label,
  isDefault = false,
}: {
  value: string;
  label: string;
  isDefault?: boolean;
}): AvailableModel {
  return {
    id: value,
    model: value,
    displayName: label,
    description: "",
    reasoningDiscovery: "known" as const,
    supportedReasoningEfforts: [
      { reasoningEffort: "medium", description: "Medium" },
    ],
    defaultReasoningEffort: "medium",
    isDefault,
  };
}

function executionOptions({
  models,
  selectedOnlyModels = [],
  providers = [],
}: {
  models: AvailableModel[];
  selectedOnlyModels?: AvailableModel[];
  providers?: ProviderInfo[];
}): SystemExecutionOptionsResponse {
  return {
    providers,
    models,
    selectedOnlyModels,
    permissionCeiling: "full",
    modelLoadError: null,
  };
}

function ComposerShell({ children }: { children: ReactNode }) {
  const shellRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(
    () =>
      registerActiveComposerCandidate({
        typeText: () => false,
        shell: () => shellRef.current,
        surface: null,
        host: null,
      }),
    [],
  );
  return (
    <div ref={shellRef} data-app-composer>
      {children}
    </div>
  );
}

function renderPicker({
  language = "en",
  onSelectedProviderChange = vi.fn(),
  onModelChange = vi.fn(),
  onReasoningChange = vi.fn(),
  onServiceTierChange = vi.fn(),
  serviceTierValue,
  serviceTierOptions = [],
  serviceTierSupportByProvider,
  alternateProvider = makeProviderInfo({ id: "claude-code" }),
  modelOptions = codexModels,
  modelValue = modelOptions[0]?.value ?? "",
  pickerReasoningOptions = reasoningOptions,
  reasoningValue = "medium",
  moreModelOptions = [],
  pickerProviderOptions = providerOptions,
  alternateProviderModels,
  providerRouting,
  selectedProviderId = "codex",
  modelIsLoading = false,
  reasoningIsLoading = false,
  modelLoadError = null,
  compact = false,
  splitPane = false,
  muted = false,
  handoff,
  agentSections,
  onAgentOptionChange = vi.fn(),
}: {
  language?: InterfaceLanguage;
  onSelectedProviderChange?: ((value: string) => void) | null;
  onModelChange?: (value: string) => void;
  onReasoningChange?: (value: ReasoningLevel) => void;
  onServiceTierChange?: (value: ServiceTier) => void;
  serviceTierValue?: ServiceTier;
  serviceTierOptions?: readonly ProviderOptionDescriptor[];
  serviceTierSupportByProvider?: Record<string, boolean>;
  alternateProvider?: ProviderInfo;
  modelOptions?: readonly ModelPickerOption[];
  modelValue?: string;
  pickerReasoningOptions?: readonly PickerOption<ReasoningLevel>[];
  reasoningValue?: ReasoningLevel;
  moreModelOptions?: readonly ModelPickerOption[];
  pickerProviderOptions?: readonly ProviderPickerOption[];
  alternateProviderModels?: AvailableModel[];
  providerRouting?: SystemProvidersQuery;
  selectedProviderId?: string;
  modelIsLoading?: boolean;
  reasoningIsLoading?: boolean;
  modelLoadError?: SystemExecutionOptionsModelLoadError | null;
  compact?: boolean;
  splitPane?: boolean;
  muted?: boolean;
  handoff?: ModelReasoningPickerHandoff;
  agentSections?: readonly SessionOptionMenuSection[];
  onAgentOptionChange?: (optionId: string, value: SessionOptionChoice) => void;
} = {}) {
  const { queryClient, wrapper } = createQueryClientTestHarness();
  queryClient.setQueryData(
    systemExecutionOptionsQueryKey({
      environmentId: providerRouting?.environmentId ?? null,
      hostId: providerRouting?.hostId ?? null,
      providerId: "claude-code",
    }),
    executionOptions({
      models: alternateProviderModels ?? [
        availableModel({
          value: "claude-opus-4-7",
          label: "Claude Opus 4.7",
          isDefault: true,
        }),
      ],
      providers: [alternateProvider],
    }),
  );

  const picker = (
    <ComposerShell>
      <ModelReasoningPicker
        providerOptions={pickerProviderOptions}
        providerRouting={providerRouting}
        selectedProviderId={selectedProviderId}
        onSelectedProviderChange={onSelectedProviderChange ?? undefined}
        hasMultipleProviders
        modelValue={modelValue}
        modelOptions={modelOptions}
        moreModelOptions={moreModelOptions}
        modelIsLoading={modelIsLoading}
        modelLoadError={modelLoadError}
        onModelChange={onModelChange}
        reasoningValue={reasoningValue}
        reasoningOptions={pickerReasoningOptions}
        reasoningIsLoading={reasoningIsLoading}
        onReasoningChange={onReasoningChange}
        serviceTierValue={serviceTierValue}
        serviceTierOptions={serviceTierOptions}
        onServiceTierChange={onServiceTierChange}
        serviceTierSupportByProvider={serviceTierSupportByProvider}
        muted={muted}
        handoff={handoff}
        agentSections={agentSections}
        onAgentOptionChange={onAgentOptionChange}
      />
      <button type="button">Composer action</button>
    </ComposerShell>
  );
  const pickerWithPane = splitPane ? (
    <PaneContext.Provider value={splitPaneContext}>
      {picker}
    </PaneContext.Provider>
  ) : (
    picker
  );
  render(
    <LanguageContext.Provider value={language}>
      {compact ? (
        <CompactViewportOverrideProvider isCompactViewport>
          {pickerWithPane}
        </CompactViewportOverrideProvider>
      ) : (
        pickerWithPane
      )}
    </LanguageContext.Provider>,
    { wrapper },
  );

  return {
    onSelectedProviderChange,
    onModelChange,
    onReasoningChange,
    onServiceTierChange,
    onAgentOptionChange,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  commandHandlers.clear();
  vi.clearAllMocks();
});

await ModelReasoningMenu.preload();

describe("Доступность и язык выбора модели", () => {
  const providers = [
    { value: "vale", label: "Vale" },
    { value: "ridge", label: "Ridge" },
  ];
  const models = Array.from({ length: 6 }, (_, index) => ({
    value: String(index),
    label: "Peak " + index,
  }));

  it.each([
    {
      language: "en",
      trigger: /^Provider, model and reasoning/,
      dialog: "Model",
      fast: "Fast mode",
      handoff: "Hand off to new thread",
      header: "Handoff to new thread",
      source: "Vale (current thread)",
      exit: "Exit handoff",
    },
    {
      language: "ru",
      trigger: /^Провайдер, модель и рассуждение/,
      dialog: "Модель",
      fast: "Быстрый режим",
      handoff: "Продолжить в новом треде",
      header: "Передача в новый тред",
      source: "Vale (текущий тред)",
      exit: "Отменить передачу",
    },
  ] as const)(
    "называет диалог, режим и действия на языке $language",
    ({ language, trigger, dialog, fast, handoff, header, source, exit }) => {
      renderPicker({
        language,
        pickerProviderOptions: providers,
        selectedProviderId: "vale",
        modelOptions: models.slice(0, 2),
        serviceTierOptions: [{ id: "fast", label: "Fast" }],
        serviceTierValue: "fast",
        handoff: {
          sourceProviderId: "vale",
          active: false,
          onStart: vi.fn(),
          onExit: vi.fn(),
          onSelect: vi.fn(),
        },
      });
      const opener = screen.getByRole("button", { name: trigger });
      expect(opener.querySelector("[title]")?.getAttribute("title")).toContain(
        fast,
      );
      fireEvent.click(opener);
      expect(screen.getByRole("dialog", { name: dialog })).toBeTruthy();
      expect(screen.getByText(dialog)).toBeTruthy();
      expect(
        screen.getByRole("switch", { name: fast, checked: true }),
      ).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Peak 0", pressed: true }),
      ).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Peak 1", pressed: false }),
      ).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: handoff }));
      expect(screen.getByRole("dialog", { name: header })).toBeTruthy();
      expect(
        screen.getByRole("button", { name: source, pressed: true }),
      ).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: exit }));
      expect(screen.getByRole("dialog", { name: dialog })).toBeTruthy();
    },
  );

  it("отделяет клавиатурный фокус от выбранного провайдера", () => {
    renderPicker({
      pickerProviderOptions: providers,
      selectedProviderId: "vale",
      modelOptions: models.slice(0, 2),
    });
    const opener = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });
    fireEvent.keyDown(opener, { key: "Enter" });
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog");
    expect(dialog.className).not.toContain("starting:");
    const selected = screen.getByRole("button", {
      name: "Vale",
      pressed: true,
    });
    const next = screen.getByRole("button", { name: "Ridge", pressed: false });
    act(() => next.focus());
    expect(document.activeElement).toBe(next);
    expect(screen.getByRole("tooltip").textContent).toBe("Ridge");
    expect(next.classList.contains("focus-visible:ring-inset")).toBe(true);
    expect(next.classList.contains("focus-visible:ring-2")).toBe(true);
    expect(selected.classList.contains("border-foreground")).toBe(true);
    expect(selected.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(next);
    expect(screen.getByRole("button", { name: "Ridge", pressed: true })).toBe(
      next,
    );
    expect(selected.getAttribute("aria-pressed")).toBe("false");
    act(() => selected.focus());
    expect(screen.getByRole("tooltip").textContent).toBe("Vale");
    fireEvent.keyDown(selected, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([false, true])(
    "сохраняет aria-selected у вариантов поиска, компактный режим – %s",
    async (compact) => {
      renderPicker({
        language: "ru",
        compact,
        pickerProviderOptions: providers,
        selectedProviderId: "vale",
        modelOptions: models,
      });
      fireEvent.click(
        screen.getByRole("button", {
          name: /^Провайдер, модель и рассуждение/,
        }),
      );
      expect(
        await screen.findByRole("dialog", { name: "Модель" }),
      ).toBeTruthy();
      const search = await screen.findByRole("combobox", {
        name: "Поиск моделей",
      });
      expect(search.getAttribute("aria-controls")).toBe(
        screen.getByRole("listbox", { name: "Модели" }).id,
      );
      const option = screen.getByRole("option", {
        name: "Peak 0",
        selected: true,
      });
      expect(option.hasAttribute("aria-pressed")).toBe(false);
      expect(
        screen.getByRole("option", { name: "Peak 1", selected: false }),
      ).toBeTruthy();
      fireEvent.change(search, { target: { value: "nothing" } });
      expect(screen.getByText("Модели не найдены")).toBeTruthy();
    },
  );

  it("локализует вложенный диалог и сохраняет имя модели провайдера", () => {
    renderPicker({
      language: "ru",
      moreModelOptions: [{ value: "legacy", label: "Model" }],
    });
    fireEvent.click(
      screen.getByRole("button", { name: /^Провайдер, модель и рассуждение/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Ещё модели" }));
    const submenu = screen.getByRole("dialog", { name: "Ещё модели" });
    expect(
      submenu.contains(
        screen.getByRole("button", { name: "Model", pressed: false }),
      ),
    ).toBe(true);
  });

  it("показывает причину ошибки загрузки в меню и в подсказке", () => {
    renderPicker({
      language: "ru",
      pickerProviderOptions: providers,
      selectedProviderId: "vale",
      modelOptions: [],
      modelLoadError: {
        providerId: "vale",
        code: "missing_executable",
        detail: null,
      },
    });
    const opener = screen.getByRole("button", {
      name: /^Провайдер, модель и рассуждение/,
    });
    expect(opener.textContent).toContain("Выбрать модель");
    expect(opener.querySelector("[title]")?.getAttribute("title")).toContain(
      "Не удалось загрузить модели Vale. CLI не найден.",
    );
    fireEvent.click(opener);
    expect(screen.getByText("CLI не найден")).toBeTruthy();
  });

  it("при Escape дожидается перехода из текущего состояния без новой анимации", async () => {
    renderPicker();
    const trigger = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });
    fireEvent.pointerDown(trigger);
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog");
    expect(dialog.classList.contains("motion-safe:starting:opacity-0")).toBe(
      true,
    );
    expect(
      dialog.classList.contains("motion-safe:transition-[opacity,scale]"),
    ).toBe(true);
    expect(dialog.classList).toContain("motion-safe:starting:scale-95");
    expect(dialog.classList).toContain(
      "motion-safe:data-[state=closed]:scale-95",
    );
    expect(dialog.classList).toContain(
      "motion-safe:data-[state=closed]:opacity-0",
    );
    for (const name of dialog.classList) {
      if (name.includes("scale-95"))
        expect(name.startsWith("motion-safe:")).toBe(true);
    }
    expect(dialog.className).not.toMatch(/animate-(in|out)|zoom-/);
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    Object.defineProperty(dialog, "getAnimations", {
      value: () => [{ transitionProperty: "opacity", finished }],
    });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog").getAttribute("data-state")).toBe(
      "closed",
    );
    await act(async () => finish());
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Подсказка при смене модели", () => {
  const full = {
    ...availableModel({ value: "peak", label: "Peak", isDefault: true }),
    supportedReasoningEfforts: reasoningEffortsForLevels([
      "medium",
      "high",
      "max",
    ]),
  };
  const short = {
    ...availableModel({ value: "ridge", label: "Ridge" }),
    supportedReasoningEfforts: reasoningEffortsForLevels(["medium", "high"]),
  };
  const catalog = resolveModelCatalogSelection({
    models: [full, short],
    selectedOnlyModels: [availableModel({ value: "vale", label: "Vale" })],
    selectedModel: "peak",
    preferredReasoningLevel: "max",
    provider: undefined,
    catalogIsVerified: true,
    formatModelLabel: (name) => name,
  });
  const defaults = {
    modelOptions: catalog.modelOptions,
    moreModelOptions: catalog.moreModelOptions,
    reasoningValue: catalog.reasoningLevel,
    pickerReasoningOptions: catalog.reasoningOptions,
  };
  const high = "Reasoning will change from Max to High";
  const medium = "Reasoning will change from Max to Medium";

  function open() {
    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );
  }

  it("обновляет подсказку стрелками без поиска и при входе в подменю", async () => {
    const { onModelChange, onReasoningChange, onSelectedProviderChange } =
      renderPicker(defaults);
    open();
    const peak = screen.getByRole("button", { name: "Peak" });
    const provider = screen.getByRole("button", {
      name: providerOptions[0].label,
    });
    act(() => provider.focus());
    fireEvent.keyDown(provider, { key: "ArrowDown" });
    expect(document.activeElement).toBe(peak);
    fireEvent.keyDown(peak, { key: "ArrowDown" });
    const ridge = screen.getByRole("button", { name: "Ridge" });
    expect(document.activeElement).toBe(ridge);
    expect(screen.getByTitle(high)).toBeTruthy();
    fireEvent.keyDown(ridge, { key: "ArrowDown" });
    expect(screen.queryByTitle(high)).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "More models" }), {
      key: "ArrowRight",
    });
    expect(await screen.findByTitle(medium)).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "Vale" }), {
      key: "ArrowLeft",
    });
    expect(screen.queryByTitle(medium)).toBeNull();
    expect(onSelectedProviderChange).not.toHaveBeenCalled();
    expect(onModelChange).not.toHaveBeenCalled();
    expect(onReasoningChange).not.toHaveBeenCalled();
  });

  it("различает наведение и выделение в поиске, выбирает клавишей Enter", () => {
    const { onModelChange, onReasoningChange } = renderPicker({
      ...defaults,
      modelOptions: [...catalog.modelOptions, ...manyCodexModels],
    });
    open();
    const search = screen.getByRole("combobox");
    fireEvent.keyDown(search, { key: "ArrowUp" });
    expect(screen.queryByTitle(medium)).toBeNull();
    const active = search.getAttribute("aria-activedescendant");
    fireEvent.pointerEnter(screen.getByRole("option", { name: "Ridge" }));
    expect(screen.getByTitle(high)).toBeTruthy();
    expect(search.getAttribute("aria-activedescendant")).toBe(active);
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(screen.queryByTitle(high)).toBeNull();
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(screen.getByTitle(high)).toBeTruthy();
    expect(screen.getByRole("option", { selected: true }).textContent).toBe(
      "Peak",
    );
    fireEvent.change(search, { target: { value: "vale" } });
    expect(screen.queryByTitle(high)).toBeNull();
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(screen.getByTitle(medium)).toBeTruthy();
    expect(onModelChange).not.toHaveBeenCalled();
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onModelChange).toHaveBeenCalledExactlyOnceWith("vale");
    expect(onReasoningChange).not.toHaveBeenCalled();
  });

  it("в компактном меню показывает переход до первого касания", async () => {
    const { onModelChange } = renderPicker({ ...defaults, compact: true });
    open();
    const ridge = await screen.findByRole("option", { name: "Ridge" });
    expect(ridge.getAttribute("aria-description")).toBe(high);
    expect(ridge.contains(screen.getByTitle(high))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "More models" }));
    expect(
      screen
        .getByRole("option", { name: "Vale" })
        .getAttribute("aria-description"),
    ).toBe(medium);
    expect(onModelChange).not.toHaveBeenCalled();
    fireEvent.click(ridge);
    expect(onModelChange).toHaveBeenCalledExactlyOnceWith("ridge");
  });

  it("передаёт в новый тред тот уровень, который показан в подсказке", () => {
    const onSelect = vi.fn();
    const { onModelChange } = renderPicker({
      ...defaults,
      handoff: {
        sourceProviderId: providerOptions[0].value,
        active: true,
        onStart: vi.fn(),
        onExit: vi.fn(),
        onSelect,
      },
    });
    open();
    const ridge = screen.getByRole("button", { name: "Ridge" });
    fireEvent.pointerEnter(ridge);
    expect(screen.getByTitle(high)).toBeTruthy();
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(ridge);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith({
      providerId: providerOptions[0].value,
      model: "ridge",
      reasoningLevel: "high",
    });
    expect(onModelChange).not.toHaveBeenCalled();
  });
});

describe("ModelReasoningPicker", () => {
  it.each([
    ["ArrowRight", "medium", "high"],
    ["ArrowLeft", "high", "medium"],
  ] as const)(
    "adjusts reasoning with %s on the focused trigger",
    (key, value, next) => {
      const { onReasoningChange } = renderPicker({ reasoningValue: value });
      const trigger = screen.getByRole("button", {
        name: /^Provider, model and reasoning/,
      });
      trigger.focus();
      fireEvent.keyDown(trigger, { key });
      expect(onReasoningChange).toHaveBeenCalledExactlyOnceWith(next);
      expect(document.activeElement).toBe(trigger);
    },
  );

  it.each([
    ["ArrowLeft", "medium"],
    ["ArrowRight", "high"],
  ] as const)("stops at the reasoning limit for %s", (key, value) => {
    const { onReasoningChange } = renderPicker({ reasoningValue: value });
    fireEvent.keyDown(
      screen.getByRole("button", {
        name: /^Provider, model and reasoning/,
      }),
      { key },
    );
    expect(onReasoningChange).not.toHaveBeenCalled();
  });

  it("keeps the page interactive and closes when focus leaves", async () => {
    renderPicker();
    const trigger = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });
    await expectNonmodalPicker({
      trigger,
      open: () => fireEvent.click(trigger),
      content: () => screen.queryByRole("button", { name: "5.5" }),
    });
  });

  it("adjusts reasoning in an empty search but preserves text navigation", () => {
    const { onReasoningChange, onModelChange } = renderPicker({
      modelOptions: manyCodexModels,
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: /^Provider, model and reasoning/,
      }),
    );
    const search = screen.getByPlaceholderText("Search models");
    fireEvent.keyDown(search, { key: "ArrowRight" });
    expect(onReasoningChange).toHaveBeenCalledExactlyOnceWith("high");
    fireEvent.change(search, { target: { value: "o4" } });
    fireEvent.keyDown(search, { key: "ArrowRight" });
    expect(onReasoningChange).toHaveBeenCalledTimes(1);
    expect(onModelChange).not.toHaveBeenCalled();
  });

  it("adjusts reasoning from a model row without changing the model", () => {
    const { onReasoningChange, onModelChange } = renderPicker();
    fireEvent.click(
      screen.getByRole("button", {
        name: /^Provider, model and reasoning/,
      }),
    );
    const model = screen.getByRole("button", { name: "5.5" });
    model.focus();
    fireEvent.keyDown(model, { key: "ArrowRight" });
    expect(onReasoningChange).toHaveBeenCalledExactlyOnceWith("high");
    expect(onModelChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(model);
  });

  it.each(["Enter", " ", "Spacebar", "ArrowRight"])(
    "opens the submenu with %s without pointer hover or reasoning changes",
    async (key) => {
      const { onReasoningChange } = renderPicker({
        moreModelOptions: [{ value: "legacy", label: "Legacy" }],
      });
      fireEvent.click(
        screen.getByRole("button", {
          name: /^Provider, model and reasoning/,
        }),
      );
      const moreModels = screen.getByRole("button", { name: "More models" });
      act(() => moreModels.focus());
      fireEvent.keyDown(moreModels, {
        key,
      });
      expect(onReasoningChange).not.toHaveBeenCalled();
      expect(moreModels.getAttribute("aria-expanded")).toBe("true");
      await waitFor(() => {
        expect(document.activeElement).toBe(
          screen.getByRole("button", { name: "Legacy" }),
        );
      });
      fireEvent.keyDown(screen.getByRole("button", { name: "Legacy" }), {
        key: "ArrowLeft",
      });
      expect(moreModels.getAttribute("aria-expanded")).toBe("false");
      await waitFor(() => {
        expect(document.activeElement).toBe(moreModels);
      });
    },
  );

  it.each(["Enter", "ArrowRight"])(
    "reaches More models from the search box and opens it with %s",
    async (key) => {
      const { onReasoningChange } = renderPicker({
        modelOptions: manyCodexModels,
        moreModelOptions: [{ value: "legacy", label: "Legacy" }],
      });
      fireEvent.click(
        screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
      );
      const search = screen.getByPlaceholderText("Search models");
      await waitFor(() => {
        expect(document.activeElement).toBe(search);
      });
      fireEvent.keyDown(search, { key: "ArrowUp" });
      const moreModels = screen.getByRole("button", { name: "More models" });
      expect(search.getAttribute("aria-activedescendant")).toBe(moreModels.id);

      fireEvent.keyDown(search, { key });
      expect(moreModels.getAttribute("aria-expanded")).toBe("true");
      expect(onReasoningChange).not.toHaveBeenCalled();
      await waitFor(() => {
        expect(document.activeElement).toBe(
          screen.getByRole("button", { name: "Legacy" }),
        );
      });

      fireEvent.keyDown(screen.getByRole("button", { name: "Legacy" }), {
        key: "ArrowLeft",
      });
      expect(moreModels.getAttribute("aria-expanded")).toBe("false");
      await waitFor(() => {
        expect(document.activeElement).toBe(search);
      });
      expect(search.getAttribute("aria-activedescendant")).toBe(moreModels.id);
    },
  );

  it("moves between submenu models with Up and Down and wraps", async () => {
    const { onModelChange } = renderPicker({
      moreModelOptions: [
        { value: "legacy", label: "Legacy" },
        { value: "older", label: "Older" },
      ],
    });
    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );
    const moreModels = screen.getByRole("button", { name: "More models" });
    act(() => moreModels.focus());
    fireEvent.keyDown(moreModels, { key: "Enter" });
    const legacy = await screen.findByRole("button", { name: "Legacy" });
    await waitFor(() => {
      expect(document.activeElement).toBe(legacy);
    });
    const older = screen.getByRole("button", { name: "Older" });
    fireEvent.keyDown(legacy, { key: "ArrowDown" });
    expect(document.activeElement).toBe(older);
    fireEvent.keyDown(older, { key: "ArrowDown" });
    expect(document.activeElement).toBe(legacy);
    fireEvent.keyDown(legacy, { key: "ArrowUp" });
    expect(document.activeElement).toBe(older);
    fireEvent.click(older);
    expect(onModelChange).toHaveBeenCalledExactlyOnceWith("older");
  });

  it("keeps focus in the search box while the pointer opens and leaves More models", async () => {
    renderPicker({
      modelOptions: manyCodexModels,
      moreModelOptions: [{ value: "legacy", label: "Legacy" }],
    });
    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );
    const search = screen.getByPlaceholderText("Search models");
    await waitFor(() => {
      expect(document.activeElement).toBe(search);
    });
    const moreModels = screen.getByRole("button", { name: "More models" });

    fireEvent.pointerEnter(moreModels);
    expect(moreModels.getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Legacy" })).not.toBeNull();
    });
    expect(document.activeElement).toBe(search);

    fireEvent.pointerEnter(screen.getByRole("option", { name: "o3" }));
    expect(moreModels.getAttribute("aria-expanded")).toBe("false");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(search);
  });

  it("opens the submenu on click without a preceding hover and selects a model", () => {
    const { onModelChange } = renderPicker({
      moreModelOptions: [{ value: "legacy", label: "Legacy" }],
    });
    const trigger = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });
    fireEvent.click(trigger);
    const moreModels = screen.getByRole("button", { name: "More models" });
    fireEvent.click(moreModels);
    expect(moreModels.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Legacy" }));
    expect(onModelChange).toHaveBeenCalledExactlyOnceWith("legacy");
    expect(moreModels.getAttribute("aria-expanded")).toBe("false");
  });

  it("dismisses a hover-opened submenu and switches to keyboard opening", async () => {
    renderPicker({
      moreModelOptions: [{ value: "legacy", label: "Legacy" }],
    });
    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );
    const moreModels = screen.getByRole("button", { name: "More models" });
    fireEvent.pointerEnter(moreModels);
    expect(moreModels.getAttribute("aria-expanded")).toBe("true");
    fireEvent.pointerEnter(screen.getByRole("button", { name: "5.5" }));
    expect(moreModels.getAttribute("aria-expanded")).toBe("false");
    act(() => moreModels.focus());
    fireEvent.keyDown(moreModels, { key: "Enter" });
    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Legacy" }),
      );
    });
    fireEvent.keyDown(screen.getByRole("button", { name: "Legacy" }), {
      key: "Escape",
    });
    expect(moreModels.getAttribute("aria-expanded")).toBe("false");
    await waitFor(() => {
      expect(document.activeElement).toBe(moreModels);
    });
  });

  it("keeps submenu ArrowRight navigation from changing reasoning", async () => {
    const { onReasoningChange, onModelChange } = renderPicker({
      moreModelOptions: [{ value: "legacy", label: "Legacy" }],
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: /^Provider, model and reasoning/,
      }),
    );
    fireEvent.pointerEnter(screen.getByRole("button", { name: "More models" }));
    const submenuModel = await screen.findByRole("button", { name: "Legacy" });
    act(() => submenuModel.focus());
    fireEvent.keyDown(submenuModel, { key: "ArrowRight" });
    expect(onReasoningChange).not.toHaveBeenCalled();
    expect(onModelChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(submenuModel);
    fireEvent.click(submenuModel);
    expect(onModelChange).toHaveBeenCalledExactlyOnceWith("legacy");
  });

  it("leaves modified arrows and models without reasoning alone", () => {
    const { onReasoningChange } = renderPicker();
    const trigger = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });
    for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) {
      fireEvent.keyDown(trigger, { key: "ArrowRight", [modifier]: true });
    }
    expect(onReasoningChange).not.toHaveBeenCalled();
    cleanup();
    renderPicker({ pickerReasoningOptions: [], onReasoningChange });
    fireEvent.keyDown(
      screen.getByRole("button", {
        name: /^Provider, model and reasoning/,
      }),
      { key: "ArrowRight" },
    );
    expect(onReasoningChange).not.toHaveBeenCalled();
  });

  it("keeps a failed provider tab visible with its provider-plugin error", () => {
    renderPicker({
      modelOptions: [],
      modelValue: "",
      pickerReasoningOptions: [],
      modelLoadError: {
        providerId: "codex",
        code: "provider_unavailable",
        detail: null,
      },
    });

    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );

    expect(screen.getByRole("button", { name: "Codex" })).not.toBeNull();
    expect(screen.getByText("Could not load models for Codex.")).not.toBeNull();
    expect(screen.getByText("Provider plugin failed to load")).not.toBeNull();
  });

  it("names the missing CLI in one short line and links it to the install page", () => {
    renderPicker({
      modelOptions: [],
      modelValue: "",
      pickerReasoningOptions: [],
      pickerProviderOptions: [
        {
          value: "codex",
          label: "Codex",
          brandPrefix: "GPT-",
          installUrl: "https://developers.openai.com/codex/cli",
        },
        { value: "claude-code", label: "Claude Code", brandPrefix: "Claude " },
      ],
      modelLoadError: {
        providerId: "codex",
        code: "missing_executable",
        detail:
          "Pult could not find the Codex CLI on this machine. Install Codex (https://developers.openai.com/codex/cli) or put `codex` on PATH, then retry.",
      },
    });

    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );

    expect(screen.getByText("Could not load models for Codex.")).not.toBeNull();
    const reason = screen.getByText("CLI not found");
    expect(reason.tagName).toBe("A");
    expect(reason.getAttribute("href")).toBe(
      "https://developers.openai.com/codex/cli",
    );
    expect(screen.queryByText(/put `codex` on PATH/)).toBeNull();
  });

  it("shows the provider's sign-in instructions beneath a signed-out model-load error", () => {
    renderPicker({
      modelOptions: [],
      modelValue: "",
      pickerReasoningOptions: [],
      modelLoadError: {
        providerId: "codex",
        code: "auth_required",
        detail:
          "Authentication required. To sign in, run this in a terminal on the machine that hosts the thread, then try again: agent login --device",
      },
    });

    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );

    expect(screen.getByText("Not signed in")).not.toBeNull();
    expect(screen.getByText(/agent login --device$/)).not.toBeNull();
  });

  it("shows the underlying failure detail beneath a generic model-load error", () => {
    renderPicker({
      modelOptions: [],
      modelValue: "",
      pickerReasoningOptions: [],
      modelLoadError: {
        providerId: "codex",
        code: "failed",
        detail: "Pult could not find the Codex CLI on this machine.",
      },
    });

    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );

    expect(screen.getByText("Could not load models for Codex.")).not.toBeNull();
    expect(
      screen.getByText("Pult could not find the Codex CLI on this machine."),
    ).not.toBeNull();
    expect(
      screen.getByTitle(
        "Could not load models for Codex. Pult could not find the Codex CLI on this machine.",
      ),
    ).not.toBeNull();
  });

  it.each(["cached", "uncached"])(
    "keeps the selected model visible while its %s catalog loads",
    (cache) => {
      renderPicker({
        modelIsLoading: true,
        modelValue: "gpt-5.5",
        modelOptions: cache === "cached" ? codexModels : [],
        pickerReasoningOptions: cache === "cached" ? reasoningOptions : [],
      });
      const trigger = screen.getByRole("button", {
        name: /^Provider, model and reasoning/,
      });

      expect(trigger.textContent).toContain("5.5");
      expect(trigger.textContent).toContain("Medium");
      expect(trigger.textContent).not.toContain("Loading models");

      fireEvent.click(trigger);

      expect(
        screen.getByRole("status", { name: "Loading models" }),
      ).not.toBeNull();
    },
  );

  it("holds the trigger and model-list layout with skeletons while loading", () => {
    renderPicker({
      modelOptions: [],
      modelValue: "",
      pickerReasoningOptions: [],
      modelIsLoading: true,
    });
    const trigger = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });

    expect(
      trigger.querySelectorAll("[data-model-loading-placeholder]"),
    ).toHaveLength(2);
    expect(trigger.textContent).not.toContain("Loading models...");

    fireEvent.click(trigger);

    const loadingStatus = screen.getByRole("status", {
      name: "Loading models",
    });
    expect(
      loadingStatus.querySelectorAll("[data-model-loading-row]"),
    ).toHaveLength(4);
    expect(screen.queryByText("Loading models…")).toBeNull();
  });

  it("cycles models backward from a Tab-focused composer control", () => {
    const { onModelChange } = renderPicker({
      modelOptions: [
        { value: "gpt-5.5", label: "GPT-5.5" },
        { value: "gpt-5.2", label: "GPT-5.2" },
      ],
    });
    const target = screen.getByRole("button", {
      name: "Composer action",
    });

    expect(
      commandHandlers.get("modelPicker.cycleModelBackward")?.({ target }),
    ).toBe(true);
    expect(onModelChange).toHaveBeenCalledWith("gpt-5.2");
  });

  it("cycles reasoning backward in canonical order and wraps", () => {
    const { onReasoningChange } = renderPicker({
      pickerReasoningOptions: [
        { value: "max", label: "Max" },
        { value: "low", label: "Low" },
        { value: "high", label: "High" },
      ],
      reasoningValue: "low",
    });
    const target = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });

    expect(
      commandHandlers.get("modelPicker.cycleReasoningBackward")?.({ target }),
    ).toBe(true);
    expect(onReasoningChange).toHaveBeenCalledWith("max");
  });

  it("swallows the provider cycle chord when provider switching is locked", () => {
    renderPicker({ onSelectedProviderChange: null });
    const lockedTarget = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });
    expect(
      commandHandlers.get("modelPicker.cycleProvider")?.({
        target: lockedTarget,
      }),
    ).toBe(true);
  });

  it("does not swallow the provider cycle chord outside its composer", () => {
    renderPicker({ onSelectedProviderChange: null, splitPane: true });
    const outsideTarget = document.createElement("textarea");
    document.body.append(outsideTarget);

    expect(
      commandHandlers.get("modelPicker.cycleProvider")?.({
        target: outsideTarget,
      }),
    ).toBe(false);
  });

  it("still opens the split pane's picker from an unrelated editable", () => {
    renderPicker({ splitPane: true });
    const outsideTarget = document.createElement("textarea");
    document.body.append(outsideTarget);

    act(() => {
      expect(
        commandHandlers.get("modelPicker.toggle")?.({ target: outsideTarget }),
      ).toBe(true);
    });
    expect(screen.getByRole("dialog")).not.toBeNull();
  });

  it("cycles the provider while the picker popover is open", () => {
    const { onSelectedProviderChange } = renderPicker();
    const trigger = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });
    fireEvent.click(trigger);

    expect(
      commandHandlers.get("modelPicker.cycleProvider")?.({ target: trigger }),
    ).toBe(true);
    expect(onSelectedProviderChange).toHaveBeenCalledWith("claude-code");
  });

  it("keeps search focused and clears it when switching providers", () => {
    const alternateProviderModels = [
      "claude-opus-4-7",
      "claude-sonnet-4-7",
      "claude-haiku-4-6",
      "claude-opus-4-6",
      "claude-sonnet-4-6",
      "claude-haiku-4-5",
    ].map((value, index) =>
      availableModel({
        value,
        label: value,
        isDefault: index === 0,
      }),
    );
    const { onSelectedProviderChange, onModelChange } = renderPicker({
      modelOptions: manyCodexModels,
      alternateProviderModels,
    });
    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );
    const search = screen.getByPlaceholderText("Search models");
    search.focus();
    fireEvent.change(search, { target: { value: "o4" } });
    fireEvent.keyDown(search, { key: "ArrowDown" });

    const claudeTab = screen.getByRole("button", { name: "Claude Code" });
    if (fireEvent.mouseDown(claudeTab)) claudeTab.focus();
    fireEvent.click(claudeTab);

    expect(onSelectedProviderChange).toHaveBeenCalledWith("claude-code");
    const nextSearch = screen.getByPlaceholderText(
      "Search models",
    ) as HTMLInputElement;
    expect(nextSearch.value).toBe("");
    expect(document.activeElement).toBe(nextSearch);
    fireEvent.keyDown(nextSearch, { key: "Enter" });
    expect(onModelChange).not.toHaveBeenCalled();
  });

  it("cycles the provider backward while the picker popover is open", () => {
    const { onSelectedProviderChange } = renderPicker({
      pickerProviderOptions: [
        ...providerOptions,
        { value: "cursor", label: "Cursor" },
      ],
    });
    const trigger = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });
    fireEvent.click(trigger);

    expect(
      commandHandlers.get("modelPicker.cycleProviderBackward")?.({
        target: trigger,
      }),
    ).toBe(true);
    expect(onSelectedProviderChange).toHaveBeenCalledWith("cursor");
  });

  it("stays open while changing both the model and reasoning effort", () => {
    const { onModelChange, onReasoningChange } = renderPicker({
      modelOptions: [...codexModels, { value: "gpt-5.2", label: "GPT-5.2" }],
    });

    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );
    fireEvent.click(screen.getByText("5.2"));

    expect(onModelChange).toHaveBeenCalledWith("gpt-5.2");
    expect(screen.getByRole("dialog")).not.toBeNull();

    fireEvent.click(screen.getByText("High"));

    expect(onReasoningChange).toHaveBeenCalledWith("high");
    expect(screen.getByRole("dialog")).not.toBeNull();
  });

  it("marks the portaled picker as native no-drag content", () => {
    renderPicker();

    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );

    expect(
      screen.getByRole("dialog").getAttribute("data-pult-portaled-overlay"),
    ).toBe("");
  });

  it("caps the desktop picker and scrolls only the model list", () => {
    renderPicker({ modelOptions: manyCodexModels });

    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );

    const menu = screen.getByRole("dialog");
    expect(menu.className).toContain(
      "max-h-[min(var(--radix-popover-content-available-height),calc(100dvh-0.5rem))]",
    );
    expect(menu.className).toContain("overflow-hidden");

    const scrollers = [
      ...(menu.className.includes("overflow-y-auto") ? [menu] : []),
      ...menu.querySelectorAll<HTMLElement>("[class*='overflow-y-auto']"),
    ];
    expect(scrollers).toHaveLength(1);

    const models = screen.getByRole("listbox", { name: "Models" });
    expect(scrollers[0]).toBe(models);
    expect(models.className).toContain("overscroll-contain");
    expect(models.className).toContain("max-h-64");
    expect(models.contains(screen.getByText("High"))).toBe(false);
  });

  it("leaves compact drawer height and scrolling to the responsive shell", async () => {
    renderPicker({ compact: true, modelOptions: manyCodexModels });

    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );

    expect(screen.getByRole("dialog").className).not.toContain("100dvh");
    expect(
      (await screen.findByRole("listbox", { name: "Models" })).className,
    ).not.toContain("max-h-");
  });

  it("commits a provider tab immediately and keeps its models selectable", async () => {
    const { onSelectedProviderChange, onModelChange } = renderPicker();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^Provider, model and reasoning/,
      }),
    );
    expect(screen.getAllByText("5.5")).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Claude Code" }));

    expect(onSelectedProviderChange).toHaveBeenCalledWith("claude-code");
    expect(await screen.findByText("Opus 4.7")).not.toBeNull();
    expect(screen.getAllByText("5.5")).toHaveLength(1);
    expect(onModelChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Opus 4.7"));

    expect(onSelectedProviderChange).toHaveBeenCalledTimes(1);
    expect(onModelChange).toHaveBeenCalledWith("claude-opus-4-7");
  });

  it("discards provider browsing on Escape without starting a handoff", async () => {
    const onStart = vi.fn();
    const onSelect = vi.fn();
    const onExit = vi.fn();
    const { onSelectedProviderChange, onModelChange, onReasoningChange } =
      renderPicker({
        handoff: {
          sourceProviderId: "codex",
          active: false,
          onStart,
          onExit,
          onSelect,
        },
      });
    const trigger = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "Claude Code" }));
    expect(await screen.findByText("Opus 4.7")).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });

    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onStart).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    expect(onExit).not.toHaveBeenCalled();
    expect(onSelectedProviderChange).not.toHaveBeenCalled();
    expect(onModelChange).not.toHaveBeenCalled();
    expect(onReasoningChange).not.toHaveBeenCalled();

    fireEvent.click(trigger);
    expect(screen.queryByRole("button", { name: "Exit handoff" })).toBeNull();
    expect(screen.queryByText("Opus 4.7")).toBeNull();
    expect(screen.getByRole("button", { name: "5.5" })).not.toBeNull();
  });

  it("commits a handoff model directly from a provider preview", async () => {
    const onStart = vi.fn();
    const onSelect = vi.fn();
    const { onSelectedProviderChange, onModelChange } = renderPicker({
      handoff: {
        sourceProviderId: "codex",
        active: false,
        onStart,
        onExit: vi.fn(),
        onSelect,
      },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Claude Code" }));
    fireEvent.click(await screen.findByText("Opus 4.7"));

    expect(onSelect).toHaveBeenCalledExactlyOnceWith({
      providerId: "claude-code",
      model: "claude-opus-4-7",
      reasoningLevel: "medium",
    });
    expect(onStart).not.toHaveBeenCalled();
    expect(onSelectedProviderChange).not.toHaveBeenCalled();
    expect(onModelChange).not.toHaveBeenCalled();
  });

  it("can hand off within the source provider and exit the picker mode", () => {
    const onSelect = vi.fn();
    const onExit = vi.fn();
    const onStart = vi.fn();
    const { onModelChange } = renderPicker({
      pickerProviderOptions: providerOptions.filter(
        (provider) => provider.value === "codex",
      ),
      handoff: {
        sourceProviderId: "codex",
        active: false,
        onStart,
        onExit,
        onSelect,
      },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Hand off to new thread" }),
    );
    expect(onStart).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "5.5" }));
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ providerId: "codex" }),
    );
    expect(onModelChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Exit handoff" }));
    expect(onExit).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Exit handoff" })).toBeNull();
  });

  it("does not offer a fallback catalog as the removed handoff provider's models", () => {
    const onSelect = vi.fn();
    renderPicker({
      alternateProvider: makeProviderInfo({ id: "codex" }),
      alternateProviderModels: [
        availableModel({
          value: "fallback-model",
          label: "Fallback model",
          isDefault: true,
        }),
      ],
      handoff: {
        sourceProviderId: "codex",
        active: false,
        onStart: vi.fn(),
        onExit: vi.fn(),
        onSelect,
      },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Hand off to new thread" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Claude Code" }));

    expect(screen.queryByText("Fallback model")).toBeNull();
    act(() => {
      commandHandlers.get("modelPicker.cycleModel")?.({
        target: document.body,
      });
    });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it.each([
    ["modelPicker.cycleModel", "claude-sonnet-4-6"],
    ["modelPicker.cycleModelBackward", "claude-haiku-4-5"],
  ])(
    "%s selects from the handoff provider without changing the source",
    async (command, expectedModel) => {
      const onSelect = vi.fn();
      const { onModelChange, onReasoningChange, onSelectedProviderChange } =
        renderPicker({
          handoff: {
            sourceProviderId: "codex",
            active: false,
            onStart: vi.fn(),
            onExit: vi.fn(),
            onSelect,
          },
          providerRouting: { environmentId: "env-source" },
          alternateProviderModels: [
            availableModel({
              value: "claude-opus-4-7",
              label: "Claude Opus 4.7",
              isDefault: true,
            }),
            availableModel({
              value: "claude-sonnet-4-6",
              label: "Claude Sonnet 4.6",
            }),
            availableModel({
              value: "claude-haiku-4-5",
              label: "Claude Haiku 4.5",
            }),
          ],
        });
      fireEvent.click(
        screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Hand off to new thread" }),
      );
      fireEvent.click(screen.getByRole("button", { name: "Claude Code" }));
      await screen.findByText("Opus 4.7");
      act(() => {
        commandHandlers.get(command)?.({ target: document.body });
      });
      expect(onSelect).toHaveBeenCalledExactlyOnceWith({
        providerId: "claude-code",
        model: expectedModel,
        reasoningLevel: "medium",
      });
      expect(onModelChange).not.toHaveBeenCalled();
      expect(onReasoningChange).not.toHaveBeenCalled();
      expect(onSelectedProviderChange).not.toHaveBeenCalled();
    },
  );

  it.each(["modelPicker.cycleReasoning", "modelPicker.cycleReasoningBackward"])(
    "%s keeps the handoff preview and applies its reasoning to selection",
    async (command) => {
      const onSelect = vi.fn();
      const { onModelChange, onReasoningChange } = renderPicker({
        handoff: {
          sourceProviderId: "codex",
          active: false,
          onStart: vi.fn(),
          onExit: vi.fn(),
          onSelect,
        },
        alternateProviderModels: [
          {
            ...availableModel({
              value: "claude-opus-4-7",
              label: "Claude Opus 4.7",
              isDefault: true,
            }),
            reasoningDiscovery: "known" as const,
            supportedReasoningEfforts: [
              { reasoningEffort: "medium", description: "Medium" },
              { reasoningEffort: "high", description: "High" },
            ],
          },
        ],
      });
      fireEvent.click(
        screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Hand off to new thread" }),
      );
      fireEvent.click(screen.getByRole("button", { name: "Claude Code" }));
      await screen.findByText("Opus 4.7");
      act(() => {
        commandHandlers.get(command)?.({ target: document.body });
      });
      expect(
        screen.getByRole("button", { name: "Codex (current thread)" }),
      ).not.toBeNull();
      fireEvent.click(screen.getByText("Opus 4.7"));
      expect(onSelect).toHaveBeenCalledExactlyOnceWith({
        providerId: "claude-code",
        model: "claude-opus-4-7",
        reasoningLevel: "high",
      });
      expect(onModelChange).not.toHaveBeenCalled();
      expect(onReasoningChange).not.toHaveBeenCalled();
    },
  );

  it("keeps handoff mode when browsing the current provider", () => {
    const onSelect = vi.fn();
    const onExit = vi.fn();
    const { onSelectedProviderChange } = renderPicker({
      selectedProviderId: "claude-code",
      handoff: {
        sourceProviderId: "codex",
        active: true,
        onStart: vi.fn(),
        onExit,
        onSelect,
      },
    });
    const trigger = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });
    fireEvent.click(trigger);
    fireEvent.click(
      screen.getByRole("button", { name: "Codex (current thread)" }),
    );
    expect(onExit).not.toHaveBeenCalled();
    expect(onSelectedProviderChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Exit handoff" })).not.toBeNull();
    fireEvent.click(trigger);
    fireEvent.click(trigger);
    expect(screen.getByRole("button", { name: "Exit handoff" })).not.toBeNull();
  });

  it("loads no other provider on open and prefetches only the hovered tab on the routed host", async () => {
    vi.mocked(sdk.system.executionOptions).mockImplementation(
      () => new Promise<SystemExecutionOptionsResponse>(() => undefined),
    );
    renderPicker({
      providerRouting: { hostId: "h1" },
      pickerProviderOptions: [
        { value: "codex", label: "Codex" },
        { value: "cursor", label: "Cursor" },
        { value: "pi", label: "Pi" },
      ],
    });
    const requested = () =>
      vi
        .mocked(sdk.system.executionOptions)
        .mock.calls.map(([args]) => `${args?.hostId}/${args?.providerId}`);

    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );
    fireEvent.pointerEnter(screen.getByRole("button", { name: "Codex" }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByRole("dialog")).not.toBeNull();
    expect(requested()).toEqual([]);

    fireEvent.pointerEnter(screen.getByRole("button", { name: "Pi" }));
    await vi.waitFor(() => expect(requested()).toEqual(["h1/pi"]));
  });

  it("loads provider models on the compose-selected host", async () => {
    renderPicker({ providerRouting: { hostId: "host-remote" } });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^Provider, model and reasoning/,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Claude Code" }));

    expect(await screen.findByText("Opus 4.7")).not.toBeNull();
  });

  it("keeps duplicate Pi models distinct by their nested provider", () => {
    const apiModel = "openai/gpt-5.3-codex-spark";
    const subscriptionModel = "openai-codex/gpt-5.3-codex-spark";
    const modelLabel = "GPT-5.3 Codex Spark";
    const { onModelChange } = renderPicker({
      modelOptions: [
        { value: apiModel, label: modelLabel, routeProviderId: "openai" },
        {
          value: subscriptionModel,
          label: modelLabel,
          routeProviderId: "openai-codex",
        },
      ],
      modelValue: subscriptionModel,
      pickerProviderOptions: [{ value: "pi", label: "Pi" }],
      selectedProviderId: "pi",
    });

    const trigger = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });
    expect(trigger.textContent).toContain(modelLabel);
    expect(trigger.textContent).not.toContain("openai-codex");

    fireEvent.click(trigger);

    expect(screen.getAllByText(modelLabel)).toHaveLength(3);
    const apiQualifier = screen.getByText("openai");
    expect(screen.getByText("openai-codex")).not.toBeNull();

    fireEvent.click(apiQualifier);

    expect(onModelChange).toHaveBeenCalledWith(apiModel);
  });

  it("ranks primary and selected-only model matches together", () => {
    const looseMatch = "Super GPT-4 Compatibility";
    const directMatch = "GPT-4 Turbo";
    renderPicker({
      modelOptions: [
        { value: "super-gpt-4", label: looseMatch },
        { value: "alpha", label: "Alpha" },
        { value: "beta", label: "Beta" },
        { value: "gamma", label: "Gamma" },
        { value: "delta", label: "Delta" },
      ],
      moreModelOptions: [{ value: "gpt-4-turbo", label: directMatch }],
      pickerProviderOptions: [{ value: "codex", label: "Codex" }],
    });

    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );
    fireEvent.change(screen.getByPlaceholderText("Search models"), {
      target: { value: "gpt4" },
    });

    const directResult = screen.getByText(directMatch);
    const looseResult = screen.getAllByText(looseMatch).at(-1);
    expect(looseResult).toBeTruthy();
    if (!looseResult) return;
    expect(
      directResult.compareDocumentPosition(looseResult) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
  });

  it("returns the results viewport to the top when searching", () => {
    renderPicker({ modelOptions: manyCodexModels });

    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );

    const search = screen.getByPlaceholderText("Search models");
    const list = screen.getByRole("listbox", { name: "Models" });
    list.scrollTop = 120;

    fireEvent.change(search, { target: { value: "o4" } });

    expect(list.scrollTop).toBe(0);
  });

  it("resets retained mobile browse state after the drawer closes", () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    renderPicker({ compact: true, modelOptions: manyCodexModels });
    const trigger = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });

    fireEvent.click(trigger);
    act(() => frames.splice(0).forEach((callback) => callback(0)));
    act(() => frames.splice(0).forEach((callback) => callback(16)));
    const search = screen.getByPlaceholderText(
      "Search models",
    ) as HTMLInputElement;
    fireEvent.change(search, { target: { value: "o4" } });
    expect(search.value).toBe("o4");

    fireEvent.keyDown(document, { key: "Escape" });
    const drawer = document.querySelector<HTMLElement>(
      "[data-persistent-drawer-content]",
    );
    fireEvent.transitionEnd(drawer as HTMLElement, {
      propertyName: "transform",
    });
    fireEvent.click(trigger);

    expect(
      (screen.getByPlaceholderText("Search models") as HTMLInputElement).value,
    ).toBe("");
    expect(screen.getByText("o4-mini")).not.toBeNull();
  });

  it("reaches selected-only models by keyboard once a search flattens them", () => {
    const { onModelChange } = renderPicker({
      modelOptions: manyCodexModels,
      moreModelOptions: [{ value: "gpt-4.1-legacy", label: "GPT-4.1 Legacy" }],
    });

    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );

    const search = screen.getByPlaceholderText("Search models");
    fireEvent.change(search, { target: { value: "legacy" } });

    expect(screen.getByText("4.1 Legacy")).not.toBeNull();

    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(search, { key: "Enter" });

    expect(onModelChange).toHaveBeenCalledWith("gpt-4.1-legacy");
  });

  it("compact: keeps reasoning outside the scrollable model list", () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    renderPicker({ compact: true, modelOptions: manyCodexModels });

    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );
    act(() => frames.splice(0).forEach((callback) => callback(0)));
    act(() => frames.splice(0).forEach((callback) => callback(16)));

    const modelList = screen.getByRole("listbox", { name: "Models" });
    const reasoning = screen.getByRole("radiogroup", { name: "Reasoning" });

    expect(modelList.contains(reasoning)).toBe(false);
    for (const className of [
      "min-h-0",
      "flex-1",
      "overflow-y-auto",
      "overscroll-contain",
    ]) {
      expect(modelList.classList.contains(className)).toBe(true);
    }

    const scrollParents: string[] = [];
    for (
      let element = modelList.parentElement;
      element !== null && element.getAttribute("role") !== "dialog";
      element = element.parentElement
    ) {
      if (element.classList.contains("overflow-y-auto")) {
        scrollParents.push(element.className);
      }
    }
    expect(scrollParents).toEqual([]);
  });

  it("does not render the search box for short model lists", () => {
    renderPicker();

    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );

    expect(screen.queryByPlaceholderText("Search models")).toBeNull();
  });
});

describe("buildModelNavRows", () => {
  const primary: readonly PickerOption<string>[] = [
    { value: "a", label: "A" },
    { value: "b", label: "B" },
  ];
  const more: readonly PickerOption<string>[] = [{ value: "c", label: "C" }];

  it("puts the desktop More models submenu row last in keyboard nav", () => {
    const rows = buildModelNavRows({
      modelOptions: primary,
      moreModelOptions: more,
      isCompactViewport: false,
      isSearching: false,
      showMoreModels: false,
    });

    expect(rows).toEqual([
      { kind: "model", option: primary[0] },
      { kind: "model", option: primary[1] },
      { kind: "more-submenu" },
    ]);
  });

  it("flattens extra models inline while searching, on any viewport", () => {
    for (const isCompactViewport of [false, true]) {
      const rows = buildModelNavRows({
        modelOptions: primary,
        moreModelOptions: more,
        isCompactViewport,
        isSearching: true,
        showMoreModels: false,
      });

      expect(rows).toEqual([
        { kind: "model", option: primary[0] },
        { kind: "model", option: primary[1] },
        { kind: "model", option: more[0] },
      ]);
    }
  });

  it("compact: a toggle precedes the extra models and only lists them when expanded", () => {
    const collapsed = buildModelNavRows({
      modelOptions: primary,
      moreModelOptions: more,
      isCompactViewport: true,
      isSearching: false,
      showMoreModels: false,
    });
    expect(collapsed.map((row) => row.kind)).toEqual([
      "model",
      "model",
      "more-toggle",
    ]);

    const expanded = buildModelNavRows({
      modelOptions: primary,
      moreModelOptions: more,
      isCompactViewport: true,
      isSearching: false,
      showMoreModels: true,
    });
    expect(expanded.map((row) => row.kind)).toEqual([
      "model",
      "model",
      "more-toggle",
      "model",
    ]);
  });

  it("omits the toggle entirely when there are no extra models", () => {
    const rows = buildModelNavRows({
      modelOptions: primary,
      moreModelOptions: [],
      isCompactViewport: true,
      isSearching: false,
      showMoreModels: true,
    });

    expect(rows).toEqual([
      { kind: "model", option: primary[0] },
      { kind: "model", option: primary[1] },
    ]);
  });
});

describe("ModelReasoningPicker service tiers", () => {
  afterEach(() => setPluginAssetIcons(new Map()));

  const fast = { id: "fast", label: "Fast", description: "1.5x speed" };
  const ultrafast = { id: "ultrafast", label: "Ultrafast" };

  function openPicker(): void {
    fireEvent.click(
      screen.getByRole("button", { name: /^Provider, model and reasoning/ }),
    );
  }

  it("offers a single tier as an on/off switch", () => {
    const { onServiceTierChange } = renderPicker({
      serviceTierOptions: [fast],
      serviceTierValue: "default",
    });
    openPicker();

    expect(screen.queryByRole("radiogroup", { name: "Speed" })).toBeNull();
    const toggle = screen.getByRole("switch", { name: "Fast mode" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    expect(onServiceTierChange).toHaveBeenCalledExactlyOnceWith("fast");
  });

  it("turns a single selected tier back to default", () => {
    const { onServiceTierChange } = renderPicker({
      serviceTierOptions: [fast],
      serviceTierValue: "fast",
    });
    openPicker();

    const toggle = screen.getByRole("switch", { name: "Fast mode" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle);
    expect(onServiceTierChange).toHaveBeenCalledExactlyOnceWith("default");
  });

  it("offers several tiers as a choice that includes default", () => {
    const { onServiceTierChange } = renderPicker({
      serviceTierOptions: [fast, ultrafast],
      serviceTierValue: "fast",
    });
    openPicker();

    expect(screen.queryByRole("switch")).toBeNull();
    const speed = screen.getByRole("radiogroup", { name: "Speed" });
    const choices = [...speed.querySelectorAll('[role="radio"]')];
    expect(choices.map((choice) => choice.textContent)).toEqual([
      "Default",
      "Fast",
      "Ultrafast",
    ]);
    expect(
      choices.map((choice) => choice.getAttribute("aria-checked")),
    ).toEqual(["false", "true", "false"]);
    fireEvent.click(screen.getByRole("radio", { name: "Ultrafast" }));
    expect(onServiceTierChange).toHaveBeenCalledExactlyOnceWith("ultrafast");
  });

  it("shows a tier the model no longer offers as default", () => {
    renderPicker({
      serviceTierOptions: [fast, ultrafast],
      serviceTierValue: "flex",
    });
    openPicker();

    expect(
      screen
        .getByRole("radio", { name: "Default" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("hides the control when the model has no tiers", () => {
    renderPicker({ serviceTierOptions: [], serviceTierValue: "fast" });
    openPicker();

    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Speed" })).toBeNull();
  });

  it("names the selected tier on the trigger", () => {
    renderPicker({
      serviceTierOptions: [fast, ultrafast],
      serviceTierValue: "ultrafast",
    });

    expect(screen.getByTitle(/\(Ultrafast mode\)$/)).toBeTruthy();
  });

  it.each([
    ["fast", "Zap"],
    ["ultrafast", "provider-codex/ultrafast"],
  ])("shows the %s tier's icon on the trigger", (tier, icon) => {
    setPluginAssetIcons(
      new Map([["provider-codex/ultrafast", "/icons/ultrafast.svg"]]),
    );
    renderPicker({
      serviceTierOptions: [
        fast,
        { ...ultrafast, icon: "provider-codex/ultrafast" },
      ],
      serviceTierValue: tier,
    });

    const trigger = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });
    const icons = [...trigger.querySelectorAll("[data-icon]")].map((node) =>
      node.getAttribute("data-icon"),
    );
    expect(icons).toContain(icon);
    expect(icons).not.toContain(
      icon === "Zap" ? "provider-codex/ultrafast" : "Zap",
    );
  });

  it("lists agent options below the models and reports each change", () => {
    const { onAgentOptionChange } = renderPicker({
      agentSections: buildSessionOptionMenuSections(
        [
          {
            type: "boolean",
            id: "daybreak",
            label: "Daybreak",
            description: null,
            category: null,
            value: false,
            pendingValue: null,
          },
          {
            type: "select",
            id: "depth",
            label: "Search depth",
            description: null,
            category: null,
            value: "shallow",
            pendingValue: "deep",
            values: [
              {
                id: "shallow",
                label: "Shallow",
                description: null,
                group: null,
              },
              { id: "deep", label: "Deep", description: null, group: null },
            ],
          },
        ],
        {},
      ),
    });
    openPicker();

    const toggle = screen.getByRole("switch", { name: "Daybreak" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    expect(onAgentOptionChange).toHaveBeenLastCalledWith("daybreak", true);

    const depth = screen.getByRole("radiogroup", { name: "Search depth" });
    expect(depth.parentElement?.textContent).toContain("from the next turn");
    expect(
      screen.getByRole("radio", { name: "Deep" }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Shallow" }));
    expect(onAgentOptionChange).toHaveBeenLastCalledWith("depth", "shallow");
  });

  it("keeps reasoning ladders on one compact row", () => {
    const levels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
    const layoutOf = (
      pickerReasoningOptions: readonly PickerOption<ReasoningLevel>[],
    ) => {
      renderPicker({
        pickerReasoningOptions,
        reasoningValue: "medium",
        serviceTierOptions: [fast, ultrafast],
        serviceTierValue: "default",
      });
      openPicker();
      const classes = [
        ...screen.getByRole("radiogroup", { name: "Reasoning" }).classList,
      ].filter((name) => /^(flex|grid)/.test(name));
      const speedWraps = screen
        .getByRole("radiogroup", { name: "Speed" })
        .classList.contains("flex-wrap");
      cleanup();
      return [classes.join(" "), speedWraps];
    };

    expect(layoutOf(reasoningOptions)).toEqual(["flex", true]);
    const standardLadder = [
      { value: "low", label: "Low" },
      { value: "medium", label: "Medium" },
      { value: "high", label: "High" },
      { value: "xhigh", label: "Extra High" },
      { value: "max", label: "Max" },
    ];
    expect(layoutOf(standardLadder)).toEqual(["flex", true]);
    expect(
      layoutOf([...standardLadder, { value: "ultra", label: "Ultra" }]),
    ).toEqual(["flex", true]);
    expect(
      layoutOf([
        ...standardLadder.slice(0, 4),
        { value: "ultracode", label: "Ultracode" },
        { value: "max", label: "Max" },
      ]),
    ).toEqual(["flex", true]);
    expect(
      layoutOf(levels.map((level) => ({ value: level, label: level }))),
    ).toEqual(["flex", true]);
    expect(
      layoutOf(
        levels.map((level) => ({ value: level, label: `Thinking: ${level}` })),
      ),
    ).toEqual(["flex", true]);
  });

  it("greys out a model the chosen options rule out and never selects it", () => {
    const { onModelChange } = renderPicker({
      modelOptions: [
        { value: "gpt-5.5", label: "GPT-5.5" },
        {
          value: "gpt-5.2",
          label: "GPT-5.2",
          disabled: true,
          disabledReason: "Turn off Daybreak to use this model",
        },
        { value: "o3", label: "o3" },
      ],
    });
    const trigger = screen.getByRole("button", {
      name: /^Provider, model and reasoning/,
    });
    commandHandlers.get("modelPicker.cycleModel")?.({ target: trigger });
    expect(onModelChange).toHaveBeenLastCalledWith("o3");

    openPicker();
    const blocked = screen
      .getByTitle("Turn off Daybreak to use this model")
      .closest("button");
    expect(blocked?.disabled).toBe(true);
    if (blocked) fireEvent.click(blocked);
    expect(onModelChange).toHaveBeenCalledTimes(1);
  });

  it("previews another provider with that provider's tiers for its model", async () => {
    renderPicker({
      serviceTierOptions: [fast, ultrafast],
      serviceTierValue: "default",
      serviceTierSupportByProvider: { codex: true, "claude-code": true },
      alternateProvider: makeProviderInfo({
        id: "claude-code",
        capabilities: { supportsServiceTier: true },
        serviceTiers: [
          { id: "default", label: "Default" },
          { id: "fast", label: "Fast" },
          { id: "turbo", label: "Turbo" },
        ],
      }),
      alternateProviderModels: [
        {
          ...availableModel({
            value: "claude-opus-4-7",
            label: "Claude Opus 4.7",
            isDefault: true,
          }),
          supportedServiceTiers: [{ id: "turbo" }],
        },
      ],
    });
    openPicker();
    expect(screen.getByRole("radiogroup", { name: "Speed" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Claude Code" }));

    expect(
      await screen.findByRole("switch", { name: "Turbo mode" }),
    ).toBeTruthy();
    expect(screen.queryByRole("radiogroup", { name: "Speed" })).toBeNull();
  });
});
