import { useState } from "react";
import {
  definePluginApp,
  type PluginPendingInteractionProps,
} from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import {
  RETRY_CONFIRMATION_RENDERER_ID,
  retryConfirmationPayloadSchema,
} from "./src/retry-confirmation.js";

function RetryConfirmation({
  interaction,
  submit,
  cancel,
}: PluginPendingInteractionProps) {
  const payload = retryConfirmationPayloadSchema.safeParse(interaction.payload);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function respond(action: () => Promise<void>) {
    setBusy(true);
    setError(false);
    try {
      await action();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {payload.success
          ? `This conversation has about ${new Intl.NumberFormat("en", {
              notation: "compact",
            }).format(
              payload.data.usedTokens,
            )} tokens. The provider may need to process the history again when the limit resets.`
          : "The retry details could not be displayed."}
      </p>
      {error && <p role="alert">Could not send your response. Try again.</p>}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => void respond(cancel)}
        >
          Cancel
        </Button>
        <Button
          type="button"
          disabled={busy || !payload.success}
          onClick={() => void respond(() => submit({ confirm: true }))}
        >
          Confirm retry
        </Button>
      </div>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.pendingInteraction({
    id: RETRY_CONFIRMATION_RENDERER_ID,
    component: RetryConfirmation,
  });
});
