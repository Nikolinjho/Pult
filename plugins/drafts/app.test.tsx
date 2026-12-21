// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { experimental_makeActionContext } from "@pult/plugin-sdk/testing";
import { loadPluginApp } from "@pult/plugin-sdk/testing/app";
import type {
  ComposerSubmitOptions,
  PluginComposerApi,
} from "@pult/plugin-sdk/app";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const originalLanguage = document.documentElement.lang;
afterEach(() => {
  document.documentElement.lang = originalLanguage;
  vi.clearAllMocks();
});

const app = await loadPluginApp(() => import("./app"));
const customization = app.composerCustomizations[0]!;
const sendMenuItem = customization.sendMenu![0]!;

function fakeComposer(fields: Partial<PluginComposerApi>): PluginComposerApi {
  return fields as PluginComposerApi;
}

describe("availability", () => {
  it("disables saving while the composer would not submit", () => {
    const disabled = sendMenuItem.disabled as (
      composer: PluginComposerApi,
    ) => boolean;
    expect(disabled(fakeComposer({ isSubmittingBlocked: true }))).toBe(true);
    expect(disabled(fakeComposer({ isSubmittingBlocked: false }))).toBe(false);
  });
});

describe("saving", () => {
  it.each(["en", "ru"])(
    "показывает результат сохранения на языке интерфейса (%s)",
    async (language) => {
      document.documentElement.lang = language;
      const ru = language === "ru";
      const submit = vi
        .fn<() => Promise<void>>()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce(undefined);
      const run = (isEmpty: boolean) =>
        sendMenuItem.run({
          ...experimental_makeActionContext(),
          composer: fakeComposer({ isEmpty, submit }),
        });

      await run(true);
      expect(toast.error).toHaveBeenCalledWith(
        ru ? "Нечего сохранять" : "Nothing to save",
        expect.objectContaining({
          description: expect.stringContaining(
            ru ? "введи сообщение" : "Type a message",
          ),
        }),
      );
      expect(submit).not.toHaveBeenCalled();

      await run(false);
      expect(toast.error).toHaveBeenLastCalledWith(
        expect.stringContaining(ru ? "Не удалось сохранить" : "Couldn’t save"),
        { description: "offline" },
      );
      expect(toast.success).not.toHaveBeenCalled();
      await run(false);
      expect(toast.success).toHaveBeenCalledWith(
        ru ? "Черновик сохранён" : "Draft saved",
      );
    },
  );

  it("submits the active composer with draft metadata", async () => {
    const submits: ComposerSubmitOptions[] = [];
    await sendMenuItem.run({
      ...experimental_makeActionContext(),
      composer: fakeComposer({
        isEmpty: false,
        submit: async (options = {}) => {
          submits.push(options);
        },
      }),
    });
    expect(submits).toEqual([
      {
        experimental_mode: "queue-if-active",
        experimental_data: { kind: "draft" },
      },
    ]);
  });

  it("does not submit an empty draft", async () => {
    const submit = vi.fn(async () => {});
    await sendMenuItem.run({
      ...experimental_makeActionContext(),
      composer: fakeComposer({ isEmpty: true, submit }),
    });
    expect(submit).not.toHaveBeenCalled();
  });
});
