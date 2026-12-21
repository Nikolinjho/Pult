import { createCoreComposerActions } from "@/lib/plugin-composer-handle";
import { requestComposerFocus } from "@/lib/composer-focus-requests";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useNavigate } from "react-router-dom";
import { usePrefersReducedMotion } from "@pult/shared-ui/hooks/use-media-query";
import { Icon, type IconName } from "@pult/shared-ui/icon";
import { ResourceActionButton } from "@pult/shared-ui/resource-list";
import { cn } from "@pult/shared-ui/lib/utils";
import { PluginNewThreadComposer } from "@/components/plugin/PluginNewThreadComposer";
import { useCreateThread } from "@/hooks/mutations/thread-runtime-mutations";
import { getPromptDraftAccessor } from "@/hooks/usePromptDraftStorage";
import { getThreadRoutePath } from "@/lib/route-paths";
import { ShowcaseFrame } from "./ShowcaseFrame";
import type { ShowcaseArchetype, ShowcaseScenes } from "./showcase-archetype";
import { accentInk, accentTint } from "./showcase-tokens";

const SLIDE_MS = 5000;

const ORBIT_POSITIONS: readonly CSSProperties[] = [
  { top: "2%", left: 0 },
  { top: "38%", left: 0 },
  { top: "72%", left: 0 },
  { top: "14%", right: 0 },
  { top: "48%", right: 0 },
  { top: "82%", right: 0 },
];

export interface ShowcaseHeroCopy {
  ariaLabel: string;
  roleDescription: string;
  pauseLabel: string;
  resumeLabel: string;
  headlineLead: string;
  composingNoun: string;
  description: string;
  tablistLabel: string;
  frameTitlePrefix: string;
  frameBadge: string;
}

export interface ShowcaseHeroComposerConfig {
  promptPrefix: string;
  placeholder: string;
  draftKey: string;
}

interface ShowcaseHeroCarouselProps {
  archetypes: readonly ShowcaseArchetype[];
  scenes: ShowcaseScenes;
  copy: ShowcaseHeroCopy;
  composer: ShowcaseHeroComposerConfig;
  rail: readonly IconName[];
  initialIndex?: number;
  autoplay?: boolean;
  composerDisabled?: boolean;
  openRequest?: { nonce: number; seed?: string; close?: boolean } | null;
  onComposingChange?: (composing: boolean) => void;
}

export function ShowcaseHeroCarousel({
  archetypes,
  scenes,
  copy,
  composer,
  rail,
  initialIndex = 0,
  autoplay = true,
  composerDisabled = false,
  openRequest = null,
  onComposingChange,
}: ShowcaseHeroCarouselProps) {
  const reducedMotion = usePrefersReducedMotion();
  const navigate = useNavigate();
  const createThread = useCreateThread();
  const promptDraft = useMemo(
    () =>
      getPromptDraftAccessor({
        kind: "plugin-new-thread",
        key: composer.draftKey,
      }),
    [composer.draftKey],
  );
  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const id = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const remainingMs = useRef(SLIDE_MS);
  const [documentHidden, setDocumentHidden] = useState(false);
  const [composerSeed, setComposerSeed] = useState<string | null>(null);
  const [composerKey, setComposerKey] = useState(0);
  const tabsRef = useRef<HTMLDivElement>(null);

  const composing = composerSeed !== null;
  const active = archetypes[activeIndex] ?? archetypes[0];
  const canAutoplay = autoplay && !reducedMotion && archetypes.length > 1;
  const paused =
    !canAutoplay ||
    userPaused ||
    hovered ||
    focused ||
    composing ||
    documentHidden;

  const toggleAutoplay = () => {
    if (userPaused) {
      setHovered(false);
      setFocused(false);
    }
    setUserPaused(!userPaused);
  };

  useEffect(() => {
    if (typeof document === "undefined") return;
    const update = () => setDocumentHidden(document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  const composerActions = useMemo(
    () =>
      createCoreComposerActions({
        ...promptDraft,
        focus: () => requestComposerFocus(promptDraft.storageKey),
      }),
    [promptDraft],
  );
  const composingRef = useRef(false);
  const setSeedAndNotify = useCallback(
    (seed: string | null, options?: { replaceDraft?: boolean }) => {
      if (seed !== null && options?.replaceDraft === true) {
        composerActions.replace({
          text: seed,
          mentions: [],
        });
      }
      const willCompose = seed !== null;
      if (composingRef.current !== willCompose) {
        composingRef.current = willCompose;
        onComposingChange?.(willCompose);
      }
      setFocused(false);
      setComposerSeed(seed);
      if (seed !== null) setComposerKey((current) => current + 1);
    },
    [onComposingChange, composerActions],
  );

  const handledRequestNonce = useRef<number | null>(null);
  const applyOpenRequest = useEffectEvent((request: typeof openRequest) => {
    if (request === null || request.nonce === handledRequestNonce.current) {
      return;
    }
    handledRequestNonce.current = request.nonce;
    setSeedAndNotify(
      request.close === true ? null : (request.seed ?? composer.promptPrefix),
      { replaceDraft: !request.close && request.seed !== undefined },
    );
  });
  useEffect(() => {
    if (composerDisabled) return;
    applyOpenRequest(openRequest);
  }, [composerDisabled, openRequest]);

  useEffect(() => {
    remainingMs.current = SLIDE_MS;
  }, [activeIndex, canAutoplay, composing]);

  useEffect(() => {
    if (paused) return;
    const started = performance.now();
    const timer = window.setTimeout(() => {
      setActiveIndex((current) => (current + 1) % archetypes.length);
    }, remainingMs.current);
    return () => {
      window.clearTimeout(timer);
      remainingMs.current = Math.max(
        0,
        remainingMs.current - (performance.now() - started),
      );
    };
  }, [activeIndex, archetypes.length, paused]);

  const focusTab = useCallback((index: number) => {
    const tabs =
      tabsRef.current?.querySelectorAll<HTMLButtonElement>("[role='tab']");
    tabs?.[index]?.focus();
  }, []);

  const handleTabKeyDown = (event: React.KeyboardEvent) => {
    const last = archetypes.length - 1;
    let next: number | null = null;
    if (event.key === "ArrowRight")
      next = activeIndex === last ? 0 : activeIndex + 1;
    else if (event.key === "ArrowLeft")
      next = activeIndex === 0 ? last : activeIndex - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    if (next === null) return;
    event.preventDefault();
    setActiveIndex(next);
    focusTab(next);
  };

  if (active === undefined) return null;

  return (
    <section
      aria-roledescription={copy.roleDescription}
      aria-label={copy.ariaLabel}
      className="flex flex-col items-center pb-4"
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(!composing)}
      onBlurCapture={(event) => {
        if (
          !(
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          )
        ) {
          setFocused(false);
        }
      }}
    >
      <h2 className="text-center text-base font-semibold tracking-tight text-foreground">
        {copy.headlineLead}{" "}
        <span
          key={composing ? "composing" : active.id}
          className={cn(
            "inline-block max-w-full [overflow-wrap:anywhere]",
            !reducedMotion &&
              "animate-in fade-in slide-in-from-bottom-1 duration-500",
          )}
          style={{
            color: composing
              ? "var(--foreground)"
              : accentInk(active.accentToken),
          }}
        >
          {composing ? copy.composingNoun : active.noun}
        </span>
      </h2>
      <p className="mt-1.5 max-w-prose text-center text-sm text-muted-foreground">
        {copy.description}
      </p>

      <div className="@container relative mt-5 grid w-full max-w-[58rem] grid-cols-1 grid-rows-1">
        <div
          className={cn(
            "relative [grid-area:1/1]",
            !reducedMotion &&
              "transition-[opacity,transform,filter] duration-300 ease-out",
            composing
              ? "pointer-events-none scale-[0.97] opacity-0 blur-[2px]"
              : "scale-100 opacity-100 blur-0",
          )}
          inert={composing}
          aria-hidden={composing}
        >
          {archetypes.map((archetype, index) => {
            const position = ORBIT_POSITIONS[index];
            if (position === undefined) return null;
            const isActive = index === activeIndex;
            return (
              <button
                key={archetype.id}
                type="button"
                tabIndex={-1}
                aria-pressed={isActive}
                onClick={() => setActiveIndex(index)}
                style={
                  {
                    ...position,
                    animationPlayState: paused ? "paused" : "running",
                    "--pult-hero-drift-duration": `${6 + index * 0.7}s`,
                    "--pult-hero-drift-delay": `${index * 0.45}s`,
                    background: isActive
                      ? accentTint(archetype.accentToken, 12)
                      : "var(--canvas)",
                    borderColor: isActive
                      ? accentTint(archetype.accentToken, 40)
                      : undefined,
                    color: isActive
                      ? accentInk(archetype.accentToken)
                      : "var(--muted-foreground)",
                  } as CSSProperties
                }
                className={cn(
                  "pult-hero-chip absolute z-10 hidden max-w-[16.5%] cursor-pointer items-center gap-1.5",
                  "rounded-lg border border-border px-2 py-1.5 text-xs font-medium @[50rem]:flex",
                  "focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none",
                  "transition-colors duration-150 hover:border-foreground/30",
                  isActive && "font-semibold",
                )}
              >
                <Icon name={archetype.icon} className="size-3 shrink-0" />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {archetype.title}
                </span>
              </button>
            );
          })}

          <ShowcaseFrame
            idPrefix={id}
            archetypes={archetypes}
            activeIndex={activeIndex}
            scenes={scenes}
            titlePrefix={copy.frameTitlePrefix}
            badge={copy.frameBadge}
            rail={rail}
            reducedMotion={reducedMotion}
            className="mx-auto h-[13rem] w-full max-w-[38rem] @[50rem]:w-[66%]"
          />
        </div>

        {composing ? (
          <div
            className={cn(
              "z-20 self-center [grid-area:1/1]",
              !reducedMotion &&
                "animate-in fade-in slide-in-from-bottom-2 duration-300",
            )}
          >
            <div className="mx-auto w-full max-w-[44rem]">
              <PluginNewThreadComposer
                key={composerKey}
                initialPrompt={composerSeed ?? undefined}
                placeholder={composer.placeholder}
                draftKey={composer.draftKey}
                focusRequest={composerKey}
                onSubmit={async (request) => {
                  const thread = await createThread.mutateAsync({
                    input: request.input,
                    projectId: request.projectId,
                    providerId: request.providerId,
                    model: request.model,
                    reasoningLevel: request.reasoningLevel,
                    permissionMode: request.permissionMode,
                    ...(request.serviceTier
                      ? { serviceTier: request.serviceTier }
                      : {}),
                    executionInputSources: request.executionInputSources,
                    environment: request.environment,
                  });
                  void navigate(
                    getThreadRoutePath({
                      projectId: thread.projectId ?? request.projectId,
                      threadId: thread.id,
                    }),
                  );
                }}
              />
            </div>
          </div>
        ) : null}
      </div>

      {!composing ? (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {canAutoplay ? (
            <ResourceActionButton
              label={userPaused ? copy.resumeLabel : copy.pauseLabel}
              icon={userPaused ? "Play" : "Pause"}
              onClick={toggleAutoplay}
            />
          ) : null}
          <div
            ref={tabsRef}
            role="tablist"
            aria-label={copy.tablistLabel}
            className="flex flex-wrap items-center justify-center"
            onKeyDown={handleTabKeyDown}
          >
            {archetypes.map((archetype, index) => {
              const isActive = index === activeIndex;
              return (
                <button
                  key={archetype.id}
                  id={`${id}-tab-${index}`}
                  aria-controls={`${id}-panel-${index}`}
                  role="tab"
                  type="button"
                  aria-selected={isActive}
                  aria-label={archetype.title}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => setActiveIndex(index)}
                  className={cn(
                    "group h-6 cursor-pointer rounded-full px-1 focus-visible:ring-1",
                    "focus-visible:ring-ring focus-visible:outline-none",
                  )}
                >
                  <span
                    className={cn(
                      "block h-1 overflow-hidden rounded-full motion-safe:transition-[width,background-color] motion-safe:duration-300",
                      isActive ? "w-10" : "w-4",
                    )}
                    style={{
                      background: isActive
                        ? accentTint(archetype.accentToken, 22)
                        : "var(--subtle-foreground)",
                    }}
                  >
                    {isActive ? (
                      <span
                        key={`${archetype.id}-${activeIndex}`}
                        data-paused={paused}
                        className={cn(
                          "block h-full w-full",
                          canAutoplay && "pult-hero-progress-fill",
                        )}
                        style={
                          {
                            "--pult-hero-slide-duration": `${SLIDE_MS}ms`,
                            background: accentInk(archetype.accentToken),
                          } as CSSProperties
                        }
                      />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
