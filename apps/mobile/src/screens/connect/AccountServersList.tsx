import type { ConnectCredential } from "@pult/connect-client";
import type { InterfaceLanguage } from "@pult/domain";
import { useState } from "react";
import { View } from "react-native";
import { useProfiles } from "@/app-shell";
import { accountServerProfile, useAccountServers } from "@/data/connect";
import { Button, GroupedRow, Spinner, Text, toast } from "@/ui";
import { SettingsSection } from "../settings/SettingsRows";

export function AccountServersList({
  credential,
  language,
}: {
  credential: ConnectCredential;
  language: InterfaceLanguage;
}) {
  const ru = language === "ru";
  const { profiles, addProfile } = useProfiles();
  const { state, reload } = useAccountServers(credential, language);
  const [adding, setAdding] = useState<string | null>(null);

  const savedHandles = new Set(
    profiles.flatMap((profile) =>
      profile.mode === "connect"
        ? [`${profile.handle} ${profile.serverUrl}`]
        : [],
    ),
  );

  const add = async (server: { handle: string; name: string; url: string }) => {
    setAdding(server.handle);
    try {
      const profile = await addProfile(
        accountServerProfile(credential, server),
      );
      toast.success(
        ru ? `Добавлен сервер ${profile.label}` : `Added ${profile.label}`,
      );
    } catch {
      toast.error(ru ? "Не удалось добавить сервер" : "Could not add server");
    } finally {
      setAdding(null);
    }
  };

  return (
    <SettingsSection
      title={ru ? "Серверы аккаунта" : "Servers on this account"}
      footnote={
        ru
          ? "Привязанные серверы появятся здесь автоматически."
          : "Your paired servers appear here automatically."
      }
      testID="connect-account-servers"
    >
      {state.status === "loading" || state.status === "idle" ? (
        <View className="flex-row items-center gap-2 px-4 py-3">
          <Spinner size="small" />
          <Text variant="footnote" tone="muted">
            {ru ? "Загрузка серверов…" : "Loading your servers…"}
          </Text>
        </View>
      ) : state.status === "error" ? (
        <View className="gap-2 px-4 py-3">
          <Text variant="footnote" tone="destructive" selectable>
            {state.failure.title}: {state.failure.message}
          </Text>
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            onPress={reload}
          >
            {ru ? "Повторить" : "Try again"}
          </Button>
        </View>
      ) : state.servers.length === 0 ? (
        <View className="px-4 py-3">
          <Text variant="footnote" tone="muted">
            {ru
              ? "К аккаунту пока не привязаны серверы."
              : "No servers are paired with this account yet."}
          </Text>
        </View>
      ) : (
        state.servers.map((server) => {
          const isSelf = server.handle === state.selfHandle;
          const saved = savedHandles.has(`${server.handle} ${server.url}`);
          const status = isSelf
            ? ru
              ? "Этот сервер"
              : "This server"
            : saved
              ? ru
                ? "Сохранён"
                : "Saved"
              : server.live
                ? ru
                  ? "В сети"
                  : "Online"
                : ru
                  ? "Не в сети"
                  : "Offline";
          return (
            <GroupedRow
              key={server.handle}
              title={server.name}
              subtitle={`${status} · ${server.url}`}
              leading="Globe"
              trailing={
                isSelf ? (
                  "checkmark"
                ) : saved ? undefined : (
                  <Button
                    size="sm"
                    variant="outline"
                    icon="Plus"
                    loading={adding === server.handle}
                    disabled={adding !== null}
                    onPress={() => void add(server)}
                    testID={`account-server-add-${server.handle}`}
                  >
                    {ru ? "Добавить" : "Add"}
                  </Button>
                )
              }
              testID={`account-server-${server.handle}`}
            />
          );
        })
      )}
    </SettingsSection>
  );
}
