import { useCallback, type ReactNode } from "react";
import { toast } from "sonner";
import { usePultNavigate } from "@pult/plugin-sdk/app";
import { cn } from "@/lib/utils";
import type { AgentRequest } from "../../contract";
import { errorText, useMrDashboardMutation } from "../queries";
import { PANEL_PATH, panelSubPath, type PanelRoute } from "./route";
import { TONE_TEXT, type Tone } from "./format";

export function Chip({
  tone = "muted",
  children,
  onClick,
  label,
}: {
  tone?: Tone;
  children: ReactNode;
  onClick?: () => void;
  label?: string;
}) {
  const className = cn(
    "inline-flex items-center gap-1 rounded-full border border-border px-1.5 text-xs leading-5",
    TONE_TEXT[tone],
  );
  if (onClick === undefined)
    return (
      <span className={className} aria-label={label}>
        {children}
      </span>
    );
  return (
    <button
      type="button"
      aria-label={label}
      className={cn(className, "hover:bg-state-hover")}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      {children}
    </button>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <h3 className="mt-4 mb-1.5 text-xs font-medium text-muted-foreground">
      {children}
    </h3>
  );
}

export type PanelNavigate = (
  route: PanelRoute,
  options?: { replace?: boolean },
) => void;

export function usePanelNavigate(): PanelNavigate {
  const navigate = usePultNavigate();
  return useCallback(
    (route: PanelRoute, options?: { replace?: boolean }) => {
      navigate.toPluginPanel(PANEL_PATH, {
        subPath: panelSubPath(route),
        replace: options?.replace === true,
      });
    },
    [navigate],
  );
}

export function useAskAgent(): {
  ask: (input: {
    key: string;
    threadId: string | null;
    request: AgentRequest;
    openThread: boolean;
  }) => Promise<void>;
  isPending: boolean;
} {
  const mutation = useMrDashboardMutation("askAgent");
  const navigate = usePultNavigate();
  const ask = useCallback(
    async (input: {
      key: string;
      threadId: string | null;
      request: AgentRequest;
      openThread: boolean;
    }) => {
      try {
        const result = await mutation.mutate({
          key: input.key,
          threadId: input.threadId,
          request: input.request,
        });
        if (input.openThread) {
          navigate.toThread(result.threadId);
          return;
        }
        toast.success(
          result.started ? "Started a thread" : "Sent to the thread's agent",
          {
            action: {
              label: "Open thread",
              onClick: () => navigate.toThread(result.threadId),
            },
          },
        );
      } catch (error) {
        toast.error(errorText(error));
      }
    },
    [mutation, navigate],
  );
  return { ask, isPending: mutation.isPending };
}
