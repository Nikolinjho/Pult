import type { InterfaceLanguage } from "@pult/domain";
import { useQuery } from "@tanstack/react-query";
import { useProfiles } from "@/app-shell/ProfilesProvider";

export function useConnectLanguage(): InterfaceLanguage {
  const { connection } = useProfiles();
  const preference = useQuery({
    queryKey: ["connectLanguage", connection?.profile.id],
    enabled:
      connection?.profile.mode === "direct" ||
      connection?.session.status === "authenticated",
    queryFn: async ({ signal }) => {
      const result = await connection?.client.sdk.system.uiPreferences.list({
        signal,
      });
      return result?.preferences["appearance.language"]?.value ?? null;
    },
    retry: false,
    staleTime: 60_000,
  });
  if (preference.data === "ru" || preference.data === "en")
    return preference.data;
  return /^ru(?:$|[-_])/iu.test(Intl.DateTimeFormat().resolvedOptions().locale)
    ? "ru"
    : "en";
}
