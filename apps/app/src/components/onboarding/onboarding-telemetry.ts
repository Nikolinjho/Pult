import type { RecordTelemetryEventRequest } from "@pult/server-contract";
import type { SystemRecordTelemetryEventOptions } from "@pult/sdk/browser";
import { sdk } from "@/lib/sdk";

export type OnboardingEntry = "first_run" | "replay";

export function recordTelemetryEvent(
  event: RecordTelemetryEventRequest,
  options?: SystemRecordTelemetryEventOptions,
): void {
  void sdk.system
    .experimental_recordTelemetryEvent(event, options)
    .catch(() => undefined);
}
