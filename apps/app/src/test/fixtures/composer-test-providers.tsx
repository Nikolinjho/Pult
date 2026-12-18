import { useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@pult/shared-ui/tooltip";
import { getUiPreferenceDefault } from "@pult/domain";
import { uiPreferencesQueryKey } from "@/hooks/queries/query-keys";

export function ComposerTestProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => {
    const client = new QueryClient();
    client.setQueryData(uiPreferencesQueryKey(), {
      preferences: {
        "appearance.language": {
          revision: 1,
          value: getUiPreferenceDefault("appearance.language"),
        },
      },
    });
    return client;
  });
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <TooltipProvider>{children}</TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
