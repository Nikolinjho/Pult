import {
  InlinePendingInteractionContext,
  PendingInteractionShell,
} from "@/components/thread/pending-interactions/PendingInteractionShell";
import { useCallback, useContext, useMemo, useState } from "react";
import { Button } from "@pult/shared-ui/button";
import type { JsonValue, PendingInteraction } from "@pult/domain";
import { PluginSlotMount } from "./PluginSlotMount";
import { Skeleton } from "@pult/shared-ui/skeleton";
import { resolvePendingInteraction } from "@/lib/plugin-slot-resolvers";
import { usePluginDisplayName } from "@/lib/plugin-logos";
import {
  usePluginFrontendSettled,
  usePluginSlotKind,
} from "@/lib/plugin-slots";
import { useStopThread } from "@/hooks/mutations/thread-runtime-mutations";
import { sdk } from "@/lib/sdk";
import { fillTemplate, useTranslate } from "@/lib/i18n";
import {
  getMutationErrorMessage,
  isNetworkTransportError,
} from "@/lib/mutation-errors";

export interface PluginPendingInteractionRequest {
  pluginId: string;
  rendererId: string;
  title: string;
  data: JsonValue;
}

interface PluginPendingInteractionComposerProps {
  interaction: Pick<
    PendingInteraction,
    "id" | "threadId" | "createdAt" | "expiresAt"
  >;
  request: PluginPendingInteractionRequest;
  origin: "plugin" | "provider";
  collapsedByDefault: boolean;
}

function submissionErrorMessage(cause: unknown): string {
  const fallbackMessage =
    cause instanceof Error ? cause.message : String(cause);
  return isNetworkTransportError(cause)
    ? getMutationErrorMessage({ error: cause, fallbackMessage })
    : fallbackMessage;
}

export function PluginPendingInteractionComposer({
  interaction,
  request,
  origin,
  collapsedByDefault,
}: PluginPendingInteractionComposerProps) {
  const t = useTranslate();
  const pendingInteractions = usePluginSlotKind("pendingInteractions");
  const pluginName = usePluginDisplayName(request.pluginId);
  const pluginSettled = usePluginFrontendSettled(request.pluginId);
  const inline = useContext(InlinePendingInteractionContext) !== null;
  const stopThread = useStopThread();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const slot = useMemo(
    () =>
      resolvePendingInteraction(
        pendingInteractions,
        request.pluginId,
        request.rendererId,
      ),
    [request.pluginId, request.rendererId, pendingInteractions],
  );
  const submit = useCallback(
    async (value: JsonValue) => {
      setSubmitting(true);
      setError(null);
      try {
        await sdk.threads.interactions.respond({
          interactionId: interaction.id,
          threadId: interaction.threadId,
          value,
        });
      } catch (cause) {
        setSubmitting(false);
        setError(submissionErrorMessage(cause));
        throw cause;
      }
    },
    [interaction.id, interaction.threadId],
  );

  const cancel = useCallback(async () => {
    setSubmitting(true);
    setError(null);
    try {
      if (origin === "provider") {
        await stopThread.mutateAsync(interaction.threadId);
      } else {
        await sdk.threads.interactions.cancel({
          interactionId: interaction.id,
          threadId: interaction.threadId,
        });
      }
    } catch (cause) {
      setSubmitting(false);
      setError(submissionErrorMessage(cause));
      throw cause;
    }
  }, [origin, interaction.id, interaction.threadId, stopThread]);
  const dismissLabel = t(origin === "plugin" ? "Cancel" : "Stop turn");

  return (
    <PendingInteractionShell
      key={interaction.id}
      label={request.title}
      expandedByDefault={!collapsedByDefault}
      errorMessage={error}
      testId="plugin-interaction-shell"
    >
      {() => (
        <>
          {inline ? null : (
            <p className="mb-4 text-xs text-muted-foreground">
              {fillTemplate(
                t(
                  origin === "plugin"
                    ? "Requested by {plugin}"
                    : "Asked by the agent through {plugin}",
                ),
                { plugin: pluginName },
              )}
            </p>
          )}
          {slot ? (
            <PluginSlotMount
              pluginId={slot.pluginId}
              slotKind="pendingInteraction"
              slotId={slot.id}
              crashFallback={
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {fillTemplate(
                      t("The plugin form crashed. {action} to continue."),
                      { action: dismissLabel },
                    )}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void cancel()}
                    disabled={submitting}
                  >
                    {dismissLabel}
                  </Button>
                </div>
              }
            >
              <fieldset disabled={submitting} className="min-w-0">
                <slot.component
                  interaction={{
                    id: interaction.id,
                    threadId: interaction.threadId,
                    title: request.title,
                    payload: request.data,
                    createdAt: interaction.createdAt,
                    expiresAt: interaction.expiresAt ?? null,
                  }}
                  submit={submit}
                  cancel={cancel}
                />
              </fieldset>
            </PluginSlotMount>
          ) : pluginSettled ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {fillTemplate(
                  t("The plugin form is unavailable. {action} to continue."),
                  { action: dismissLabel },
                )}
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => void cancel()}
                disabled={submitting}
              >
                {dismissLabel}
              </Button>
            </div>
          ) : (
            <div
              className="space-y-3"
              aria-busy="true"
              aria-label={fillTemplate(t("Loading the {plugin} form"), {
                plugin: pluginName,
              })}
              data-testid="plugin-interaction-loading"
            >
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-9 w-full" />
            </div>
          )}
        </>
      )}
    </PendingInteractionShell>
  );
}
