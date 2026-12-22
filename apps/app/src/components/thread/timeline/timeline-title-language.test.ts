import {
  TIMELINE_TITLE_COUNTS,
  TIMELINE_TITLE_LABELS,
  TIMELINE_TITLE_TEMPLATES,
  buildTimelineRowTitle,
  renderTimelineTitlePhrase,
  type TimelineTitle,
} from "@pult/thread-view";
import { describe, expect, it } from "vitest";
import { fillTemplate, translateRussian } from "@/lib/i18n";
import {
  commandRow,
  fileChangeRow,
  systemRow,
  toolRow,
} from "@/test/fixtures/thread-timeline-rows";
import {
  RUSSIAN_TIMELINE_TITLE_LANGUAGE,
  RUSSIAN_TITLE_COUNTS,
  localizeTimelineTitle,
  localizeTitleLabel,
} from "./timeline-title-language";

const slots = (text: string) => [...text.matchAll(/\{\w+\}/gu)].map(String);

function expectTranslated(english: string, russian: string) {
  expect(russian, `Нет русского перевода: ${english}`).toMatch(/[а-яё]/iu);
  expect(slots(russian).sort(), english).toEqual(slots(english).sort());
}

describe("русские заголовки ленты", () => {
  it.each(TIMELINE_TITLE_TEMPLATES)("есть перевод фразы «%s»", (template) => {
    expectTranslated(template, translateRussian(template));
  });

  it.each(Object.values(TIMELINE_TITLE_LABELS).flat())(
    "есть перевод подписи «%s»",
    (label) => {
      expectTranslated(label, translateRussian(label));
    },
  );

  it("у каждого счётчика есть три формы числа", () => {
    expect(Object.keys(RUSSIAN_TITLE_COUNTS).sort()).toEqual(
      Object.keys(TIMELINE_TITLE_COUNTS).sort(),
    );
    for (const [id, [english]] of Object.entries(TIMELINE_TITLE_COUNTS)) {
      const forms = Object.entries(RUSSIAN_TITLE_COUNTS).find(
        ([key]) => key === id,
      )?.[1];
      expect(forms, id).toHaveLength(3);
      for (const form of forms ?? []) {
        expect(form, id).toMatch(/[а-яё]/iu);
        expect(form.includes("{count}"), `${id}: ${form}`).toBe(
          english.includes("{count}") && id !== "planUpdating",
        );
      }
    }
  });
});

describe("перевод готового заголовка", () => {
  const title = (
    row: Parameters<typeof buildTimelineRowTitle>[0],
  ): TimelineTitle =>
    buildTimelineRowTitle(row, {
      summaryStyle: "bundle",
      workStyle: "default",
    });

  it("переводит фразу и длительность, а команду оставляет как есть", () => {
    const source = title(
      commandRow({ command: "make orbit", durationMs: 2_300 }),
    );
    const russian = localizeTimelineTitle(source, "ru");
    expect(source.plain).toBe("Ran make orbit (2s)");
    expect(russian.plain).toBe("Выполнено make orbit (2\u00a0с)");
    expect(russian.segments.find((segment) => segment.em)?.text).toBe(
      "make orbit",
    );
  });

  it("возвращает исходный объект для английского языка", () => {
    const source = title(commandRow({ command: "make orbit" }));
    expect(localizeTimelineTitle(source, "en")).toBe(source);
  });

  it("называет ошибку по-русски и сохраняет имя инструмента", () => {
    const { plain } = localizeTimelineTitle(
      title(toolRow({ toolName: "orbit_scan", status: "error" })),
      "ru",
    );
    expect(plain).toContain("orbit_scan");
    expect(plain).toContain("ошибка");
    expect(plain).not.toMatch(/error|Ran|tool/u);
  });

  it("сохраняет действие и путь файла", () => {
    const source = title(fileChangeRow());
    const russian = localizeTimelineTitle(source, "ru");
    expect(russian.action).toBe(source.action);
    expect(russian.decorations).toBe(source.decorations);
    expect(russian.plain).toMatch(/[а-яё]/iu);
  });

  it("переводит известный системный заголовок и не меняет неизвестный", () => {
    const provider = title(
      systemRow({ systemKind: "error", title: "Provider error" }),
    );
    expect(localizeTimelineTitle(provider, "ru").plain).toMatch(
      /^Ошибка provider/u,
    );
    const unknown = title(
      systemRow({ systemKind: "error", title: "Orbit lost" }),
    );
    expect(localizeTimelineTitle(unknown, "ru").plain).toContain("Orbit lost");
  });

  it("переводит подпись плагина с подстановкой", () => {
    expect(
      localizeTitleLabel("Checked push to orbit", "presentation", "ru"),
    ).toMatch(/[а-яё].*orbit/iu);
    expect(localizeTitleLabel("Orbit scan", "presentation", "ru")).toBe(
      "Orbit scan",
    );
  });

  it.each(TIMELINE_TITLE_TEMPLATES)(
    "не добавляет пробелы в русскую фразу «%s»",
    (template) => {
      const russian = translateRussian(template);
      const names = slots(russian).map((slot) => slot.slice(1, -1));
      const segments = renderTimelineTitlePhrase(
        {
          kind: "template",
          template,
          slots: Object.fromEntries(
            names.map((name) => [
              name,
              {
                text: `orbit-${name}`,
                em: new RegExp(`(^|\\s)\\{${name}\\}(\\s|$)`, "u").test(
                  russian,
                ),
                shimmer: false,
                truncate: true,
              },
            ]),
          ),
          style: { shimmer: false },
        },
        RUSSIAN_TIMELINE_TITLE_LANGUAGE,
      );
      expect(segments.map(({ text }) => text).join(" ")).toBe(
        fillTemplate(
          russian,
          Object.fromEntries(names.map((name) => [name, `orbit-${name}`])),
        ),
      );
    },
  );
});

describe("источник подписи", () => {
  const presentation = (pending: string, completed: string) => ({
    label: { pending, completed },
    icon: { glyph: "Toolbox" as const },
  });
  const russianPlain = (row: Parameters<typeof buildTimelineRowTitle>[0]) =>
    localizeTimelineTitle(
      buildTimelineRowTitle(row, {
        summaryStyle: "bundle",
        workStyle: "default",
      }),
      "ru",
    ).plain;
  const tool = (
    toolName: string,
    status: "pending" | "completed",
    pending: string,
    completed: string,
  ) =>
    russianPlain(
      toolRow({
        toolName,
        status,
        durationMs: null,
        presentation: presentation(pending, completed),
      }),
    );
  const form = (
    title: string,
    lifecycle: "pending" | "submitted",
    pending: string,
    completed: string,
  ) => {
    const {
      id,
      threadId,
      turnId,
      sourceSeqStart,
      sourceSeqEnd,
      startedAt,
      createdAt,
    } = toolRow();
    return russianPlain({
      id,
      threadId,
      turnId,
      sourceSeqStart,
      sourceSeqEnd,
      startedAt,
      createdAt,
      kind: "work",
      workKind: "form",
      status: lifecycle === "pending" ? "pending" : "completed",
      interactionId: "pi-orbit",
      pluginId: "orbit",
      rendererId: "orbit-form",
      title,
      lifecycle,
      statusReason: null,
      presentation: presentation(pending, completed),
      payload: null,
    });
  };

  it.each(["orbit_scan", "pult:orbit_scan", "plugin:orbit:orbit_scan"])(
    "переводит подпись Pult для инструмента %s",
    (toolName) => {
      const labels = ["Running orbit_scan", "Ran orbit_scan"] as const;
      expect(tool(toolName, "pending", ...labels)).toBe(
        "Вызывается orbit_scan",
      );
      expect(tool(toolName, "completed", ...labels)).toBe("Вызван orbit_scan");
    },
  );

  it("не меняет собственную подпись инструмента плагина", () => {
    const labels = ["Running tests", "Ran tests"] as const;
    expect(tool("pult:orbit_tests", "pending", ...labels)).toBe(
      "Running tests",
    );
    expect(tool("pult:orbit_tests", "completed", ...labels)).toBe("Ran tests");
  });

  it("переводит подпись Pult для формы плагина", () => {
    const labels = [
      "Waiting for Orbit access",
      "Submitted Orbit access",
    ] as const;
    expect(form("Orbit access", "pending", ...labels)).toBe(
      "Ожидание: Orbit access",
    );
    expect(form("Orbit access", "submitted", ...labels)).toBe(
      "Отправлено: Orbit access",
    );
  });

  it("не меняет собственную подпись формы плагина", () => {
    const labels = ["Waiting for review", "Submitted review"] as const;
    expect(form("Orbit access", "pending", ...labels)).toBe(
      "Waiting for review",
    );
    expect(form("Orbit access", "submitted", ...labels)).toBe(
      "Submitted review",
    );
  });

  it("различает источник подписи в запросе разрешения", () => {
    const owner = { kind: "tool", name: "orbit_scan" } as const;
    expect(
      localizeTitleLabel("Running orbit_scan", "presentation", "ru", owner),
    ).toBe("Вызывается orbit_scan");
    expect(
      localizeTitleLabel("Running tests", "presentation", "ru", owner),
    ).toBe("Running tests");
    expect(localizeTitleLabel("Running tests", "presentation", "ru")).toBe(
      "Running tests",
    );
  });
});
