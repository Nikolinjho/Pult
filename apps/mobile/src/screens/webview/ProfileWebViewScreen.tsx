import {
  MOBILE_BRIDGE_VERSION,
  buildBridgeInjectionScript,
  type NativeShellHandshake,
} from "@pult/mobile-bridge";
import type { InterfaceLanguage } from "@pult/domain";
import Constants from "expo-constants";
import { nativeApplicationVersion, nativeBuildVersion } from "expo-application";
import CookieManager from "@react-native-cookies/cookies";
import {
  Redirect,
  useFocusEffect,
  useIsFocused,
  useLocalSearchParams,
  useNavigation,
  type NativeStackNavigationProp,
  useRouter,
} from "expo-router";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from "react";
import { AppState, BackHandler, Linking, Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebViewKeyboardFrame } from "./WebViewKeyboardFrame";
import { WebView, type WebViewProps } from "react-native-webview";
import { revealApp, useProfiles } from "@/app-shell";
import { useConnectLanguage } from "@/data/connect/use-connect-language";
import { nativeSessionCache } from "@/lib/native";
import {
  allowsSubframeLoad,
  bridgeServersForProfiles,
  buildShellUrl,
  isExternallyOpenable,
  isShellNavigation,
  resolveOpenWindowAction,
  resolveShellLoadPath,
  resolveShellScreenState,
  revealsShellFailure,
  SHELL_ORIGIN_WHITELIST,
  shellPathFromUrl,
  shouldReloadForSession,
  subscribeToShellCommands,
  type ShellLoadPhase,
} from "@/lib/shell";
import {
  connectEnrollHref,
  firstParam,
  settingsSectionHref,
} from "@/screens/shell/hrefs";
import { useTheme } from "@/theme";
import { Button, Spinner, Text, toast } from "@/ui";
import { ProfileLoadError } from "./ProfileLoadError";
import { createProfileRoute, type ShellParams } from "./profile-route";
import { useShellBridge } from "./useShellBridge";
import {
  SHELL_NATIVE_DOWNLOADS_SUPPORTED,
  useShellFileSaver,
} from "./useShellFileSaver";

const APP_VERSION =
  nativeApplicationVersion ?? String(Constants.expoConfig?.version ?? "0.0.0");
const ANDROID_VERSION_CODE = Number(nativeBuildVersion);

const IDLE_SESSION = { status: "idle" } as const;

export function ProfileWebViewScreen() {
  const params = useLocalSearchParams<ShellParams>();
  const profileId = firstParam(params.profileId);
  const path = firstParam(params.path);
  return (
    <ProfileRoute
      key={JSON.stringify([profileId, path])}
      profileId={profileId}
      path={path}
    />
  );
}

function ProfileRoute({ profileId, path }: ShellParams) {
  const store = useProfiles();
  const { activeProfile } = store;
  const navigation =
    useNavigation<
      NativeStackNavigationProp<{ webview: ShellParams }, "webview">
    >();
  const focused = useIsFocused();
  const language = useConnectLanguage();
  const [route] = useState(() =>
    createProfileRoute({ profileId, path }, activeProfile?.id),
  );
  const [switching, setSwitching] = useState(false);
  const failureMessage =
    language === "ru"
      ? "Не удалось сменить профиль"
      : "Could not switch server";

  useEffect(() => {
    if (!focused || store.status !== "ready") return;
    void route.open(store).catch(() => toast.error(failureMessage));
  }, [failureMessage, focused, route, store]);

  const switchServer = (id: string) => {
    void route
      .switchTo(id, store, navigation, setSwitching)
      .catch(() => toast.error(failureMessage));
  };

  return (
    <ProfileShell
      key={JSON.stringify([activeProfile?.id, activeProfile?.serverUrl])}
      requestedPath={route.pathFor(activeProfile?.id)}
      language={language}
      focused={focused}
      switching={switching}
      onSwitch={switchServer}
    />
  );
}

function ProfileShell({
  requestedPath,
  language,
  focused,
  switching,
  onSwitch,
}: {
  requestedPath?: string;
  language: InterfaceLanguage;
  focused: boolean;
  switching: boolean;
  onSwitch(id: string): void;
}) {
  const { tokens } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    status,
    profiles,
    activeProfile: profile,
    connection,
  } = useProfiles();
  const session =
    connection?.profile === profile ? connection.session : IDLE_SESSION;
  const webViewRef = useRef<WebView>(null);
  const canGoBack = useRef(false);
  const [load, setLoad] = useState<ShellLoadPhase>({ kind: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [visitedPath, rememberPath] = useState<string | null>(null);

  useEffect(() => {
    canGoBack.current = false;
  }, [reloadKey]);

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android") return;
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          if (!canGoBack.current || webViewRef.current === null) return false;
          webViewRef.current.goBack();
          return true;
        },
      );
      return () => subscription.remove();
    }, []),
  );

  const sourceUrl = useMemo(() => {
    if (profile === null) return null;
    const path = resolveShellLoadPath({ visitedPath, requestedPath });
    return buildShellUrl(profile.serverUrl, path);
  }, [profile, requestedPath, visitedPath]);

  const openDeviceSettings = useCallback(() => {
    router.push(settingsSectionHref("device"));
  }, [router]);

  const onFileDownload = useShellFileSaver();

  const bridge = useShellBridge(webViewRef, {
    onReady: (path) => {
      setLoad({ kind: "ready" });
      revealApp();
      rememberPath(path);
    },
    onPath: rememberPath,
    onOpenNative: (screen) => {
      if (screen === "device-settings") openDeviceSettings();
      if (screen === "add-server") router.push("/settings/servers/add");
    },
    onSwitchServer: onSwitch,
  });

  const servers = useMemo(
    () => bridgeServersForProfiles(profiles, profile?.id ?? null),
    [profile?.id, profiles],
  );
  const hasSentServers = useRef(false);
  useEffect(() => {
    if (!hasSentServers.current) {
      hasSentServers.current = true;
      return;
    }
    bridge.send({ type: "servers", servers });
  }, [bridge, servers]);

  const connectProfileId = profile?.mode === "connect" ? profile.id : null;
  useEffect(
    () =>
      subscribeToShellCommands((command) => {
        if (command.kind === "clear-website-data") {
          webViewRef.current?.clearCache(true);
          void CookieManager.clearAll(false);
          void CookieManager.clearAll(true);
          if (connectProfileId !== null) {
            void nativeSessionCache.clear(connectProfileId);
          }
        }
        setLoad({ kind: "loading" });
        setReloadKey((value) => value + 1);
      }),
    [connectProfileId],
  );

  const safeArea = useMemo(
    () => ({
      top: insets.top,
      right: insets.right,
      bottom: insets.bottom,
      left: insets.left,
    }),
    [insets.bottom, insets.left, insets.right, insets.top],
  );
  const hasSentHandshake = useRef(false);
  useEffect(() => {
    if (!hasSentHandshake.current) {
      hasSentHandshake.current = true;
      return;
    }
    bridge.send({ type: "safe-area", safeArea });
  }, [bridge, safeArea]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") bridge.send({ type: "resume" });
    });
    return () => subscription.remove();
  }, [bridge]);

  const previousSession = useRef(session);
  useEffect(() => {
    if (
      shouldReloadForSession(previousSession.current, session, Date.now(), load)
    ) {
      setReloadKey((value) => value + 1);
      setLoad({ kind: "loading" });
    }
    previousSession.current = session;
  }, [load, session]);

  const handshake = useMemo<NativeShellHandshake | null>(() => {
    if (profile === null || sourceUrl === null) return null;
    return {
      bridgeVersion: MOBILE_BRIDGE_VERSION,
      appVersion: APP_VERSION,
      ...(Platform.OS === "android" &&
      Number.isSafeInteger(ANDROID_VERSION_CODE) &&
      ANDROID_VERSION_CODE > 0
        ? { androidVersionCode: ANDROID_VERSION_CODE }
        : {}),
      platform: Platform.OS === "android" ? "android" : "ios",
      profileMode: profile.mode,
      secureContext: sourceUrl.startsWith("https://"),
      safeArea,
      capabilities: [
        "haptic",
        "badge",
        "share",
        "open-external",
        "safe-area",
        "open-native",
      ],
      ...(SHELL_NATIVE_DOWNLOADS_SUPPORTED
        ? { nativeDownloads: true as const }
        : {}),
    };
  }, [profile, safeArea, sourceUrl]);

  const retry = useCallback(() => {
    setLoad({ kind: "loading" });
    setReloadKey((value) => value + 1);
  }, []);

  const screen = resolveShellScreenState(
    {
      storeReady: status === "ready",
      hasAnyProfile: profiles.length > 0,
      hasProfile: profile !== null && sourceUrl !== null,
      requiresSession: profile?.mode === "connect",
      session,
      load,
    },
    language,
  );

  const showsFailure = revealsShellFailure(screen, profile?.mode === "connect");
  useEffect(() => {
    if (showsFailure) revealApp();
  }, [showsFailure]);

  if (screen.kind === "no-profile") {
    return <Redirect href="/settings/servers/add" />;
  }

  if (screen.kind === "loading") {
    return (
      <View
        className="flex-1 items-center justify-center gap-3"
        testID="shell-loading"
      >
        <Spinner />
        <Text className="text-sm text-muted-foreground">{screen.message}</Text>
      </View>
    );
  }

  if (screen.kind === "error") {
    if (!focused) return null;
    return (
      <ProfileLoadError
        key={JSON.stringify(servers)}
        language={language}
        servers={servers}
        error={screen}
        switching={switching}
        onAction={
          screen.action === "retry"
            ? () => {
                if (session.status === "error") connection?.retrySession?.();
                retry();
              }
            : () =>
                router.push(
                  profile
                    ? connectEnrollHref({ profileId: profile.id })
                    : "/settings/servers",
                )
        }
        onSettings={openDeviceSettings}
        onSwitch={onSwitch}
      />
    );
  }

  if (profile === null || sourceUrl === null || handshake === null) {
    return null;
  }

  return (
    <WebViewKeyboardFrame
      style={{ flex: 1, backgroundColor: tokens.background }}
      testID="shell-webview"
    >
      <ShellWebView
        key={reloadKey}
        ref={webViewRef}
        initialUrl={sourceUrl}
        style={{ backgroundColor: tokens.background }}
        originWhitelist={SHELL_ORIGIN_WHITELIST}
        sharedCookiesEnabled
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="grant"
        hideKeyboardAccessoryView
        allowsBackForwardNavigationGestures={false}
        bounces={false}
        pullToRefreshEnabled={false}
        automaticallyAdjustContentInsets={false}
        contentInsetAdjustmentBehavior="never"
        webviewDebuggingEnabled={__DEV__}
        injectedJavaScriptBeforeContentLoaded={buildBridgeInjectionScript(
          handshake,
          servers,
        )}
        onMessage={(event) => {
          canGoBack.current = event.nativeEvent.canGoBack;
          bridge.onMessage(event);
        }}
        onShouldStartLoadWithRequest={(request) => {
          if (
            request.isTopFrame === false &&
            allowsSubframeLoad(request.url, profile.serverUrl)
          ) {
            return true;
          }
          if (isShellNavigation(request.url, profile.serverUrl)) return true;
          if (isExternallyOpenable(request.url)) {
            void Linking.openURL(request.url).catch(() => undefined);
          }
          return false;
        }}
        onFileDownload={
          SHELL_NATIVE_DOWNLOADS_SUPPORTED ? onFileDownload : undefined
        }
        onOpenWindow={
          !SHELL_NATIVE_DOWNLOADS_SUPPORTED
            ? undefined
            : (event) => {
                const { targetUrl } = event.nativeEvent;
                switch (resolveOpenWindowAction(targetUrl, profile.serverUrl)) {
                  case "save":
                    webViewRef.current?.injectJavaScript(
                      `var link = document.createElement("a");link.href = ${JSON.stringify(targetUrl)};link.download = "";document.body.append(link);link.click();link.remove();true;`,
                    );
                    return;
                  case "navigate":
                    webViewRef.current?.injectJavaScript(
                      `window.location.assign(${JSON.stringify(targetUrl)});true;`,
                    );
                    return;
                  case "external":
                    void Linking.openURL(targetUrl).catch(() => undefined);
                    return;
                  case "ignore":
                    return;
                }
              }
        }
        onNavigationStateChange={(state) => {
          canGoBack.current = state.canGoBack;
          const path = shellPathFromUrl(state.url, profile.serverUrl);
          if (path !== null) rememberPath(path);
        }}
        onLoadEnd={() =>
          setLoad((previous) =>
            previous.kind === "loading" ? { kind: "ready" } : previous,
          )
        }
        onError={() => setLoad({ kind: "failed" })}
        onHttpError={(event) => {
          const { statusCode } = event.nativeEvent;
          if (statusCode >= 400)
            setLoad({ kind: "http-error", status: statusCode });
        }}
        onContentProcessDidTerminate={retry}
        onRenderProcessGone={retry}
      />
      {screen.serverErrorStatus !== null ? (
        <View
          pointerEvents="box-none"
          className="absolute inset-x-0 bottom-0 items-center"
          style={{ paddingBottom: insets.bottom + 16 }}
          testID="shell-server-error"
        >
          <Button
            variant="outline"
            icon="Settings"
            testID="shell-server-error-device-settings"
            onPress={openDeviceSettings}
          >
            {language === "ru" ? "Настройки устройства" : "Device settings"}
          </Button>
        </View>
      ) : null}
    </WebViewKeyboardFrame>
  );
}

type ShellWebViewProps = Omit<WebViewProps, "source"> & {
  initialUrl: string;
  ref: Ref<WebView>;
};

function ShellWebView({ initialUrl, ref, ...props }: ShellWebViewProps) {
  const [source] = useState(() => ({ uri: initialUrl }));
  return <WebView {...props} ref={ref} source={source} />;
}
