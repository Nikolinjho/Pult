import type { ConnectCredential } from "@pult/connect-client";
import {
  Stack,
  useLocalSearchParams,
  useNavigation,
  useRouter,
} from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useProfiles } from "@/app-shell";
import {
  CONNECT_APEX_URL_PLACEHOLDER,
  describeEnrollmentError,
  httpOrigin,
  pairDevice,
  scannedEnrollmentInput,
  useConnectLanguage,
  resolveEnrollmentTarget,
  type AddressChange,
  type ConnectPairingInput,
  type EnrollmentFailure,
  type EnrollmentTargetInput,
} from "@/data/connect";
import { describeThisDevice } from "@/lib/device-label";
import { getProfileStore } from "@/lib/native";
import type { SessionState } from "@/lib/session";
import { useTheme } from "@/theme";
import { Button, GroupedRow, Icon, Input, Spinner, Text, toast } from "@/ui";
import { GroupedScreen } from "../settings/GroupedScreen";
import { useBadgeColors } from "../settings/settings-badges";
import { SettingsSection } from "../settings/SettingsRows";
import { firstParam } from "../shell/hrefs";
import { AccountServersList } from "./AccountServersList";
import { AddressChangeReview } from "./AddressChangeReview";
import { ConnectScanner } from "./ConnectScanner";

const IS_IOS = process.env.EXPO_OS === "ios";

type Phase =
  | { kind: "form" }
  | {
      kind: "review";
      change: AddressChange;
      label: string;
      decide(confirmed: boolean): void;
    }
  | { kind: "redeeming" }
  | { kind: "saving" }
  | { kind: "failed"; failure: EnrollmentFailure }
  | {
      kind: "enrolled";
      profileId: string;
      label: string;
      credential: ConnectCredential;
    };

interface FieldError {
  field: "code" | "server" | "apexUrl";
  message: string;
}

export function ConnectEnrollScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const colors = useBadgeColors();
  const language = useConnectLanguage();
  const ru = language === "ru";
  const attempt = useRef<AbortController | null>(null);
  useEffect(() => () => attempt.current?.abort(), []);
  const params = useLocalSearchParams<{
    code?: string;
    serverUrl?: string;
    apex?: string;
    profileId?: string;
  }>();
  const { profiles, connection } = useProfiles();
  const profileId = firstParam(params.profileId);
  const existing = profiles.find((profile) => profile.id === profileId);
  const reauth = existing?.mode === "connect" ? existing : null;
  const savedServer = httpOrigin(reauth?.serverUrl) ?? "";
  const initialServer = firstParam(params.serverUrl) ?? savedServer;
  const [code, setCode] = useState(firstParam(params.code) ?? "");
  const [server, setServer] = useState(() =>
    /^[a-z0-9-]+$/iu.test(initialServer)
      ? initialServer
      : (httpOrigin(initialServer) ?? ""),
  );
  const [apexUrl, setApexUrl] = useState(
    () => httpOrigin(firstParam(params.apex)) ?? "",
  );
  const [showAdvanced, setShowAdvanced] = useState(Boolean(params.apex));
  const [scanning, setScanning] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "form" });
  const [fieldError, setFieldError] = useState<FieldError | null>(null);

  const busy = phase.kind === "redeeming" || phase.kind === "saving";
  const firstRun = profiles.length === 0;
  const session: SessionState | null =
    phase.kind === "enrolled" && connection?.profile.id === phase.profileId
      ? connection.session
      : null;

  const submitTarget = async (
    input: EnrollmentTargetInput,
    source: "form" | "qr",
  ) => {
    if (attempt.current || (profileId !== undefined && !reauth)) return;
    setScanning(false);
    setFieldError(null);
    const target = resolveEnrollmentTarget(input, language);
    if (!target.ok) {
      setFieldError({ field: target.field, message: target.message });
      if (target.field === "apexUrl") setShowAdvanced(true);
      return;
    }
    const controller = new AbortController();
    attempt.current = controller;
    let result;
    try {
      result = await pairDevice({
        target,
        source,
        profile: reauth,
        deviceName: describeThisDevice(),
        store: getProfileStore(),
        signal: controller.signal,
        onProgress: (kind) => setPhase({ kind }),
        confirm: (change) =>
          new Promise<boolean>((decide) => {
            setPhase({
              kind: "review",
              change,
              label: reauth?.label ?? "",
              decide,
            });
          }),
      });
    } catch (error) {
      attempt.current = null;
      if (!controller.signal.aborted) {
        setPhase({
          kind: "failed",
          failure: describeEnrollmentError(error, language),
        });
      }
      return;
    }
    attempt.current = null;
    if (controller.signal.aborted) return;
    if (!result) {
      setCode("");
      setServer(savedServer);
      setApexUrl("");
      setShowAdvanced(false);
      setPhase({ kind: "form" });
      return;
    }
    setCode("");
    setPhase({ kind: "enrolled", ...result });
    toast.success(
      reauth
        ? ru
          ? `Телефон снова привязан к ${result.label}`
          : `Paired ${result.label} again`
        : ru
          ? `Телефон привязан к ${result.label}`
          : `Paired with ${result.label}`,
    );
  };

  const submit = () => void submitTarget({ code, server, apexUrl }, "form");

  const onScanned = (scan: ConnectPairingInput) => {
    if (attempt.current) return;
    const input = scannedEnrollmentInput(scan, {
      server: reauth ? savedServer : server,
      apexUrl,
    });
    setCode(input.code);
    setServer(input.server);
    setApexUrl(input.apexUrl);
    setShowAdvanced(Boolean(input.apexUrl));
    void submitTarget(input, "qr");
  };

  const done = () => router.dismissTo("/");

  const openDirectUrlForm = () => {
    const state = navigation.getState();
    const below = state ? state.routes[state.index - 1] : undefined;
    if (below?.name === "settings/servers/add") router.back();
    else router.replace("/settings/servers/add");
  };

  if (profileId !== undefined && !reauth) {
    return (
      <GroupedScreen testID="connect-profile-unavailable">
        <Text tone="destructive">
          {ru
            ? "Сохранённый профиль недоступен."
            : "Saved profile unavailable."}
        </Text>
        <Button onPress={done}>{ru ? "Готово" : "Done"}</Button>
      </GroupedScreen>
    );
  }

  if (phase.kind === "review") {
    return (
      <AddressChangeReview
        change={phase.change}
        label={phase.label}
        decide={phase.decide}
        language={language}
      />
    );
  }

  if (phase.kind === "enrolled") {
    return (
      <>
        <Stack.Screen
          options={{
            title: reauth
              ? ru
                ? "Телефон снова привязан"
                : "Paired again"
              : ru
                ? "Телефон привязан"
                : "Paired with cloud relay",
          }}
        />
        {IS_IOS ? (
          <Stack.Toolbar placement="right">
            <Stack.Toolbar.Button
              variant="done"
              accessibilityLabel={ru ? "Готово" : "Done"}
              onPress={done}
            >
              {ru ? "Готово" : "Done"}
            </Stack.Toolbar.Button>
          </Stack.Toolbar>
        ) : null}
        <GroupedScreen testID="connect-enrolled-screen">
          <SettingsSection
            footnote={
              ru
                ? "Управлять доступом телефона можно в разделе «Устройства» на панели ретранслятора."
                : "Manage this phone’s access in the relay dashboard → Machines."
            }
          >
            <View
              className="flex-row items-center gap-3 px-4 py-3"
              testID="connect-enrolled-card"
            >
              <Icon
                name="CircleCheckFilled"
                symbol="checkmark.circle.fill"
                size={28}
                color={colors.green}
              />
              <View className="min-w-0 flex-1">
                <Text variant="headline" numberOfLines={1}>
                  {phase.label}
                </Text>
                <Text variant="caption" mono numberOfLines={1} selectable>
                  {phase.credential.serverUrl}
                </Text>
                <SessionStatusLine session={session} ru={ru} />
              </View>
            </View>
          </SettingsSection>

          <AccountServersList
            credential={phase.credential}
            language={language}
          />

          <Button
            onPress={done}
            icon="ArrowRight"
            iconPosition="right"
            testID="connect-done"
          >
            {ru ? "Готово" : "Done"}
          </Button>
        </GroupedScreen>
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: reauth
            ? ru
              ? `Повторный вход в ${reauth.label}`
              : `Sign in again to ${reauth.label}`
            : firstRun
              ? ru
                ? "Подключение к ретранслятору"
                : "Connect to a cloud relay"
              : ru
                ? "Привязка через ретранслятор"
                : "Pair with cloud relay",
        }}
      />
      {IS_IOS ? (
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button
            accessibilityLabel={ru ? "Отмена" : "Cancel"}
            disabled={busy}
            onPress={() => router.back()}
          >
            {ru ? "Отмена" : "Cancel"}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}
      <GroupedScreen testID="connect-screen">
        <SettingsSection
          footnote={
            reauth
              ? ru
                ? "Создайте новый код привязки на сервере. Профиль сохранит своё место в списке."
                : "Generate a new pairing code on the server to reconnect this phone. Your saved server keeps its place."
              : ru
                ? "Создайте код привязки в плагине ретранслятора на сервере Pult."
                : "Pair this phone with your pult server through a cloud relay. Generate a code with the cloud relay plugin on your Pult server."
          }
        >
          <GroupedRow
            title={
              scanning
                ? ru
                  ? "Прекратить сканирование"
                  : "Stop scanning"
                : ru
                  ? "Сканировать QR-код"
                  : "Scan QR code"
            }
            badge={{
              icon: "GridView",
              symbol: "qrcode.viewfinder",
              color: scanning ? colors.gray : colors.blue,
            }}
            onPress={() => setScanning((value) => !value)}
            disabled={busy}
            testID="connect-scan-toggle"
          />
        </SettingsSection>
        {scanning ? (
          <ConnectScanner
            active={!busy}
            onScanned={onScanned}
            language={language}
          />
        ) : null}

        <SettingsSection
          title={ru ? "Код привязки" : "Pairing code"}
          footnote={
            fieldError?.field === "code" ? (
              <Text variant="footnote" tone="destructive">
                {fieldError.message}
              </Text>
            ) : undefined
          }
        >
          <View className="px-1">
            <Input
              value={code}
              secureTextEntry
              onChangeText={(next) => {
                setCode(next);
                if (phase.kind === "failed") setPhase({ kind: "form" });
              }}
              placeholder="ABCD-EFGH"
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="next"
              invalid={fieldError?.field === "code"}
              mono
              grouped
              editable={!busy}
              testID="connect-code-input"
            />
          </View>
        </SettingsSection>

        <SettingsSection
          title={ru ? "Сервер (имя или URL)" : "Server (handle or URL)"}
          footnote={
            fieldError?.field === "server" ? (
              <Text variant="footnote" tone="destructive">
                {fieldError.message}
              </Text>
            ) : reauth ? (
              ru ? (
                "Если адрес изменился, подтвердите его перед привязкой."
              ) : (
                "If the address changes, you’ll be asked to confirm it."
              )
            ) : ru ? (
              "Можно пропустить. По адресу сервера можно определить адрес ретранслятора."
            ) : (
              "Optional: the code already names the server. A URL also sets the cloud relay address for self-hosted gates."
            )
          }
        >
          <View className="px-1">
            <Input
              value={server}
              onChangeText={setServer}
              placeholder={
                ru
                  ? "bee или https://bee.relay.example.com"
                  : "bee or https://bee.relay.example.com"
              }
              keyboardType="url"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="go"
              onSubmitEditing={submit}
              invalid={fieldError?.field === "server"}
              mono
              grouped
              editable={!busy && reauth === null}
              testID="connect-server-input"
            />
          </View>
        </SettingsSection>

        {showAdvanced ? (
          <SettingsSection
            title={ru ? "Адрес ретранслятора" : "Cloud relay address"}
            footnote={
              fieldError?.field === "apexUrl" ? (
                <Text variant="footnote" tone="destructive">
                  {fieldError.message}
                </Text>
              ) : ru ? (
                "Адрес вашего ретранслятора для привязки телефона."
              ) : (
                "The self-hosted cloud relay gate this phone pairs through."
              )
            }
          >
            <View className="px-1">
              <Input
                value={apexUrl}
                onChangeText={setApexUrl}
                placeholder={CONNECT_APEX_URL_PLACEHOLDER}
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
                invalid={fieldError?.field === "apexUrl"}
                mono
                grouped
                editable={!busy}
                testID="connect-apex-input"
              />
            </View>
          </SettingsSection>
        ) : (
          <Button
            variant="link"
            size="sm"
            className="self-start"
            onPress={() => setShowAdvanced(true)}
            testID="connect-advanced-toggle"
          >
            {ru ? "Свой ретранслятор…" : "Self-hosted cloud relay…"}
          </Button>
        )}

        <View className="gap-2">
          {phase.kind === "failed" ? (
            <View className="gap-0.5 px-4" testID="connect-error">
              <Text
                variant="footnote"
                weight="semibold"
                tone="destructive"
                selectable
              >
                {phase.failure.title}
              </Text>
              <Text variant="footnote" tone="destructive" selectable>
                {phase.failure.message}
              </Text>
            </View>
          ) : null}
          <Button
            onPress={submit}
            loading={busy}
            disabled={code.trim().length === 0}
            icon="ArrowRight"
            iconPosition="right"
            testID="connect-submit"
          >
            {phase.kind === "redeeming"
              ? ru
                ? "Привязка…"
                : "Pairing…"
              : phase.kind === "saving"
                ? ru
                  ? "Сохранение…"
                  : "Saving…"
                : reauth
                  ? ru
                    ? "Войти снова"
                    : "Sign in again"
                  : ru
                    ? "Привязать"
                    : "Pair"}
          </Button>
          {!reauth ? (
            <Button
              variant="ghost"
              onPress={openDirectUrlForm}
              disabled={busy}
              testID="connect-use-direct"
            >
              {ru ? "Подключиться напрямую" : "Use a direct URL instead"}
            </Button>
          ) : null}
        </View>
      </GroupedScreen>
    </>
  );
}

function SessionStatusLine({
  session,
  ru,
}: {
  session: SessionState | null;
  ru: boolean;
}) {
  const { tokens } = useTheme();
  if (session === null || session.status === "idle") {
    return (
      <View className="flex-row items-center gap-2 pt-1">
        <Spinner size="small" />
        <Text variant="caption">{ru ? "Активация…" : "Activating…"}</Text>
      </View>
    );
  }
  switch (session.status) {
    case "authenticating":
      return (
        <View className="flex-row items-center gap-2 pt-1">
          <Spinner size="small" />
          <Text variant="caption" testID="connect-session-authenticating">
            {ru ? "Вход…" : "Signing in…"}
          </Text>
        </View>
      );
    case "authenticated":
      return (
        <View className="flex-row items-center gap-2 pt-1">
          <Icon
            name="Check"
            size={14}
            weight="semibold"
            color={tokens.success}
          />
          <Text
            variant="caption"
            tone="success"
            testID="connect-session-authenticated"
          >
            {ru ? "Вход выполнен" : "Signed in"}
          </Text>
        </View>
      );
    case "auth-required":
      return (
        <Text
          variant="caption"
          tone="destructive"
          selectable
          testID="connect-session-auth-required"
        >
          {ru
            ? "Не удалось войти. Привяжите телефон с новым кодом."
            : "Cloud relay could not sign this phone in. Try pairing with a new code."}
        </Text>
      );
    case "error":
      return (
        <Text
          variant="caption"
          tone="warning"
          selectable
          testID="connect-session-error"
        >
          {ru
            ? "Не удалось войти. Пробуем ещё раз…"
            : "Could not sign in yet. Retrying…"}
        </Text>
      );
  }
}
