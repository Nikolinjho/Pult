import { useCallback, useEffect, useId, useRef, useState } from "react";
import { CHROME_SUBTLE_ICON_BUTTON_FOREGROUND_CLASS } from "@/components/ui/chrome-style-tokens";
import { COARSE_POINTER_HEADER_ICON_BUTTON_CLASS } from "@/components/ui/coarse-pointer-sizing";
import { Icon } from "@/components/ui/icon";
import { CONTROL_HOVER_TRANSITION } from "@/components/ui/motion";
import { cn } from "@/lib/utils";
import {
  definePluginApp,
  useComposer,
  experimental_usePluginId,
  experimental_useUiPreference,
  type ComposerDraftSnapshot,
  useRpc,
  type ExperimentalPluginBrowserPage,
  type ExperimentalPluginBrowserToolbarActionProps,
  type JsonValue,
} from "@pult/plugin-sdk/app";
import {
  ANNOTATION_MENTION_PROVIDER_ID,
  annotationMentionLabel,
  pageMessageSchema,
  pageStateSchema,
  reactProbeSchema,
  type PageAnnotation,
  type PageState,
  type ReactComponent,
} from "./annotations.js";
import {
  THEME_TOKENS,
  buildActivateExpression,
  buildControllerExpression,
  buildReactProbeExpression,
} from "./page-script.js";
import type { agentAnnotationsRpcContract } from "./server.js";

const INACTIVE_STATE: PageState = { active: false, count: 0 };

function readTheme(): Record<string, string> {
  const computed = getComputedStyle(document.documentElement);
  const theme: Record<string, string> = {};
  for (const token of THEME_TOKENS) {
    const value = computed.getPropertyValue(`--${token}`).trim();
    if (value.length > 0) {
      theme[`--pult-${token}`] = value;
    }
  }
  return theme;
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

async function readReactComponents(
  page: ExperimentalPluginBrowserPage,
  annotationId: string,
): Promise<ReactComponent[]> {
  try {
    const parsed = reactProbeSchema.safeParse(
      await page.evaluate(buildReactProbeExpression(annotationId), {
        world: "main",
      }),
    );
    return parsed.success && parsed.data !== null ? parsed.data.components : [];
  } catch {
    return [];
  }
}

function withoutAnnotation(
  draft: ComposerDraftSnapshot,
  pluginId: string,
  id: string,
): ComposerDraftSnapshot {
  const removed = draft.mentions
    .filter(
      (mention) =>
        mention.kind === "plugin" &&
        mention.pluginId === pluginId &&
        mention.provider === ANNOTATION_MENTION_PROVIDER_ID &&
        mention.id === id,
    )
    .sort((a, b) => b.from - a.from);
  let next = draft;
  for (const match of removed) {
    const length = match.to - match.from;
    next = {
      ...next,
      text: next.text.slice(0, match.from) + next.text.slice(match.to),
      mentions: next.mentions
        .filter((mention) => mention !== match)
        .map((mention) =>
          mention.from >= match.to
            ? {
                ...mention,
                from: mention.from - length,
                to: mention.to - length,
              }
            : mention,
        ),
    };
  }
  return next;
}

export function AnnotateAction({
  url,
  experimental_page: page,
}: ExperimentalPluginBrowserToolbarActionProps) {
  const ru = experimental_useUiPreference("appearance.language") === "ru";
  const descriptionId = useId();
  const composer = useComposer();
  const pluginId = experimental_usePluginId();
  const rpc = useRpc<typeof agentAnnotationsRpcContract>();
  const pendingSaves = useRef(Promise.resolve());
  const [pageState, setState] = useState<PageState>(INACTIVE_STATE);
  const state = page === null ? INACTIVE_STATE : pageState;
  const [error, setError] = useState<string | null>(null);

  const applyState = useCallback((value: JsonValue) => {
    const parsed = pageStateSchema.safeParse(value);
    setState(parsed.success ? parsed.data : INACTIVE_STATE);
  }, []);

  const addToPrompt = useCallback(
    async (annotation: PageAnnotation) => {
      if (page === null) {
        return;
      }
      const components = await readReactComponents(page, annotation.id);
      const saved = await rpc.call("save", { ...annotation, components });
      composer.insert(
        [
          composer.text.length === 0 || /\s$/.test(composer.text) ? "" : " ",
          {
            provider: ANNOTATION_MENTION_PROVIDER_ID,
            id: saved.id,
            label: annotationMentionLabel(annotation),
          },
          " ",
        ],
        { at: "end" },
      );
      composer.focus();
    },
    [composer, page, rpc],
  );

  useEffect(() => {
    if (page === null) {
      return;
    }
    return page.onMessage((data) => {
      const parsed = pageMessageSchema.safeParse(data);
      if (!parsed.success) {
        return;
      }
      if (parsed.data.type === "state") {
        setState({ active: parsed.data.active, count: parsed.data.count });
        return;
      }
      const message = parsed.data;
      pendingSaves.current = pendingSaves.current
        .then(async () => {
          if (message.type === "annotation-delete") {
            composer.replace((draft) =>
              withoutAnnotation(draft, pluginId, message.id),
            );
          } else if (message.type === "annotation-update") {
            await rpc.call("update", {
              id: message.id,
              comment: message.comment,
            });
          } else {
            await addToPrompt(message.annotation);
          }
          setError(null);
        })
        .catch((cause: unknown) => {
          setError(errorMessage(cause));
        });
    });
  }, [addToPrompt, composer, page, pluginId, rpc]);

  useEffect(() => {
    if (page === null) return;
    let current = true;
    page.evaluate(buildControllerExpression("state")).then(
      (value) => {
        if (!current) return;
        setError(null);
        applyState(value);
      },
      () => {
        if (current) setState(INACTIVE_STATE);
      },
    );
    return () => {
      current = false;
    };
  }, [applyState, page, url]);

  useEffect(
    () => () => {
      page
        ?.evaluate(buildControllerExpression("deactivate"))
        .catch(() => undefined);
    },
    [page],
  );

  useEffect(
    () =>
      composer.onSubmitted(() => {
        pendingSaves.current = pendingSaves.current
          .then(async () => {
            if (page !== null)
              applyState(
                await page.evaluate(buildControllerExpression("clear")),
              );
          })
          .catch((cause: unknown) => setError(errorMessage(cause)));
      }),
    [composer, page, applyState],
  );

  const toggle = useCallback(() => {
    if (page === null) {
      return;
    }
    setError(null);
    const expression = state.active
      ? buildControllerExpression("deactivate")
      : buildActivateExpression(readTheme(), ru);
    page.evaluate(expression).then(applyState, (cause: unknown) => {
      setError(errorMessage(cause));
    });
  }, [applyState, page, ru, state.active]);

  const label =
    page === null
      ? ru
        ? "Аннотации доступны в приложении для компьютера"
        : "Annotate elements is available in the desktop app"
      : state.active
        ? ru
          ? "Завершить аннотирование"
          : "Stop annotating"
        : ru
          ? "Добавить аннотацию"
          : "Annotate elements";
  const failure =
    page === null || error === null
      ? null
      : ru
        ? `Не удалось выполнить действие с аннотацией. Проверь подключение и повтори попытку. ${error}`
        : `Annotation failed. Check your connection and try again. ${error}`;
  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-pressed={state.active}
        disabled={page === null}
        onClick={toggle}
        aria-describedby={failure || state.count ? descriptionId : undefined}
        title={failure ?? label}
        className={cn(
          "relative flex shrink-0 items-center justify-center rounded-md hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40",
          COARSE_POINTER_HEADER_ICON_BUTTON_CLASS,
          CONTROL_HOVER_TRANSITION,
          state.active
            ? "bg-state-active text-foreground"
            : CHROME_SUBTLE_ICON_BUTTON_FOREGROUND_CLASS,
          failure && "text-destructive",
        )}
      >
        <Icon
          name={failure ? "AlertTriangle" : "MessageSquarePlus"}
          aria-hidden
        />
        {state.count > 0 ? (
          <span
            data-testid="agent-annotations-count"
            aria-hidden
            className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-xs tabular-nums leading-none text-primary-foreground"
          >
            {state.count}
          </span>
        ) : null}
      </button>
      <span id={descriptionId} className="sr-only">
        {state.count > 0
          ? ru
            ? `Аннотаций – ${state.count}`
            : `Annotations – ${state.count}`
          : null}
        <span role="alert">{failure}</span>
      </span>
    </>
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_browserToolbarAction({
    id: "annotate",
    title: "Agent annotations",
    component: AnnotateAction,
  });
});
