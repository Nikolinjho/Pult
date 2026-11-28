import { useEffect } from "react";
import type { ProviderCliStatusResponse } from "@pult/host-daemon-contract";
import type { SystemProviderState } from "@pult/server-contract";

export function useRefetchOnUpdateNeeded({
  states,
  statesUpdatedAt,
  cliStatus,
  refetch,
}: {
  states: readonly SystemProviderState[] | undefined;
  statesUpdatedAt: number;
  cliStatus: ProviderCliStatusResponse | undefined;
  refetch: () => void;
}): void {
  const cliStatusBehind =
    cliStatus !== undefined &&
    (states ?? []).some((state) => {
      const cli = cliStatus[state.providerId];
      return (
        state.status === "unsupported_version" &&
        cli !== undefined &&
        !cli.versionUnsupported
      );
    });
  useEffect(() => {
    if (cliStatusBehind) refetch();
  }, [cliStatusBehind, statesUpdatedAt, refetch]);
}
