import type { ProfilesContextValue } from "@/app-shell/ProfilesProvider";
import { canSwitchToProfile } from "@/lib/shell/shell-servers";

export type ShellParams = { profileId?: string; path?: string };

type Profiles = Pick<
  ProfilesContextValue,
  "activeProfile" | "profiles" | "setActiveProfile"
>;

export function createProfileRoute(
  { profileId, path }: ShellParams,
  initialId: string | undefined,
) {
  const ownerId = profileId ?? initialId;
  let consumed = false;
  let pending = false;
  return {
    pathFor(id: string | undefined) {
      return id === ownerId ? path : undefined;
    },
    async open(store: Profiles) {
      if (consumed) return;
      consumed = true;
      if (
        profileId &&
        canSwitchToProfile(
          store.profiles,
          store.activeProfile?.id ?? null,
          profileId,
        )
      ) {
        await store.setActiveProfile(profileId);
      }
    },
    async switchTo(
      id: string,
      store: Profiles,
      navigation: {
        isFocused(): boolean;
        setParams(params: ShellParams): void;
      },
      setSwitching: (switching: boolean) => void,
    ) {
      if (
        pending ||
        !navigation.isFocused() ||
        !canSwitchToProfile(store.profiles, store.activeProfile?.id ?? null, id)
      ) {
        return;
      }
      pending = true;
      setSwitching(true);
      try {
        await store.setActiveProfile(id);
        if (profileId || path) {
          navigation.setParams({ profileId: undefined, path: undefined });
        }
      } finally {
        pending = false;
        setSwitching(false);
      }
    },
  };
}
