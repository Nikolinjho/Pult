import { toast } from "sonner";
import {
  definePluginApp,
  type ComposerSendMenuItem,
} from "@pult/plugin-sdk/app";

const saveDraft: ComposerSendMenuItem = {
  id: "drafts",
  label: "Save draft…",
  icon: "EditFile",
  description: "Keep this message in the queue until you send it manually.",
  disabled: (composer) => composer.isSubmittingBlocked,
  run: async ({ composer }) => {
    const ru =
      typeof document !== "undefined" && document.documentElement.lang === "ru";
    if (composer.isEmpty) {
      toast.error(ru ? "Нечего сохранять" : "Nothing to save", {
        description: ru
          ? "Сначала введи сообщение, затем сохрани его как черновик."
          : "Type a message first, then save it as a draft.",
      });
      return;
    }
    try {
      await composer.submit({
        experimental_mode: "queue-if-active",
        experimental_data: { kind: "draft" },
      });
      toast.success(ru ? "Черновик сохранён" : "Draft saved");
    } catch (error: unknown) {
      toast.error(
        ru
          ? "Не удалось сохранить черновик. Попробуй ещё раз."
          : "Couldn’t save the draft. Try again.",
        {
          description: error instanceof Error ? error.message : String(error),
        },
      );
    }
  },
};

export default definePluginApp((app) => {
  app.composer.customize({
    id: "drafts",
    scopes: ["thread", "new-thread"],
    sendMenu: [saveDraft],
  });
});
