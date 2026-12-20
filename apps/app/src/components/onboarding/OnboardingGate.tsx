import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { TooltipProvider } from "@pult/shared-ui/tooltip";
import { ScreenPaintSignal } from "@/components/ScreenPaintSignal";
import { useUpdateGeneralSettings } from "@/hooks/mutations/settings-mutations";
import { usePrimaryHost } from "@/hooks/queries/host-queries";
import {
  useHostProviderCliStatus,
  useSystemConfig,
} from "@/hooks/queries/system-queries";
import { operationFailureReason } from "./onboarding-model";
import { recordTelemetryEvent } from "./onboarding-telemetry";
import { OnboardingErrorTelemetry } from "./OnboardingErrorTelemetry";
import {
  DismissFirstPromptSuggestions,
  StartInterfaceTour,
} from "./InterfaceTourButton";

const InterfaceTour = lazy(() =>
  import("./InterfaceTour").then((module) => ({
    default: module.InterfaceTour,
  })),
);

const OnboardingFlow = lazy(() =>
  import("./OnboardingFlow").then((module) => ({
    default: module.OnboardingFlow,
  })),
);

const ONBOARDING_SEEN_STORAGE_KEY = "pult.onboarding.seen";

function readOnboardingSeen(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_SEEN_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberOnboardingSeen(): void {
  try {
    window.localStorage.setItem(ONBOARDING_SEEN_STORAGE_KEY, "1");
  } catch {
    return;
  }
}

export function OnboardingGate({ children }: { children: ReactNode }) {
  const configQuery = useSystemConfig();
  const updateSettings = useUpdateGeneralSettings();
  const [firstRunClosed, setFirstRunClosed] = useState(false);
  const [tour, setTour] = useState<"closed" | "open" | "finished">("closed");
  const startTour = useCallback(() => setTour("open"), []);
  const dismissSuggestions = useCallback(() => {
    setTour((current) => (current === "finished" ? "closed" : current));
  }, []);
  const [seenBefore] = useState(readOnboardingSeen);

  const settings = configQuery.data?.generalSettings;
  const completedAt = settings?.onboardingCompletedAt;
  const prefetchInstallInfo = completedAt === null;
  const primaryHost = usePrimaryHost({ enabled: prefetchInstallInfo });
  useHostProviderCliStatus({
    hostId: primaryHost?.id ?? null,
    enabled: prefetchInstallInfo,
  });
  useEffect(() => {
    if (typeof completedAt === "string") rememberOnboardingSeen();
  }, [completedAt]);

  if (
    firstRunClosed &&
    typeof completedAt === "string" &&
    !updateSettings.isPending
  ) {
    setFirstRunClosed(false);
  }

  const app = (
    <StartInterfaceTour.Provider value={startTour}>
      <DismissFirstPromptSuggestions.Provider
        value={tour === "finished" ? dismissSuggestions : null}
      >
        {children}
      </DismissFirstPromptSuggestions.Provider>
      {tour === "open" && (
        <Suspense fallback={null}>
          <InterfaceTour onClose={setTour} />
        </Suspense>
      )}
    </StartInterfaceTour.Provider>
  );

  if (settings === undefined) {
    return seenBefore || configQuery.isError || configQuery.failureCount > 0
      ? app
      : null;
  }

  const firstRun = settings.onboardingCompletedAt === null && !firstRunClosed;
  if (!firstRun && !firstRunClosed) return app;
  if (firstRun && tour !== "closed") setTour("closed");
  const entry = seenBefore ? "replay" : "first_run";

  return (
    <>
      {firstRunClosed ? app : null}
      <TooltipProvider delayDuration={300} disableHoverableContent>
        <div
          hidden={firstRunClosed}
          className="flex h-dvh w-full flex-col bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[var(--pult-safe-area-bottom,env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)]"
        >
          <OnboardingErrorTelemetry
            entry={entry}
            initialStep="agent"
            closing={firstRunClosed}
          >
            <Suspense fallback={null}>
              <OnboardingFlow
                initialStep="agent"
                entry={entry}
                closing={firstRunClosed}
                onClose={(lastStep) => {
                  setFirstRunClosed(true);
                  updateSettings.mutate(
                    {
                      ...settings,
                      onboardingCompletedAt: new Date().toISOString(),
                    },
                    {
                      onSuccess: startTour,
                      onError: (error) => {
                        recordTelemetryEvent({
                          name: "onboarding_operation",
                          properties: {
                            entry,
                            step: lastStep,
                            operation: "finish",
                            outcome: "failed",
                            failure_reason: operationFailureReason(error),
                          },
                        });
                        setFirstRunClosed(false);
                      },
                    },
                  );
                }}
              />
              <ScreenPaintSignal />
            </Suspense>
          </OnboardingErrorTelemetry>
        </div>
      </TooltipProvider>
    </>
  );
}
