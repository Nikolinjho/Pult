import type { InterfaceLanguage } from "@pult/domain";
import type { BridgeServer } from "@pult/mobile-bridge";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AppState,
  BackHandler,
  Keyboard,
  type KeyDownEvent,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  View,
  useWindowDimensions,
} from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/theme";
import { Button, EmptyStatePanel, Icon, Text } from "@/ui";
import { SHEET_CORNER_RADIUS } from "@/ui/Sheet";
import {
  CONFIRM_THRESHOLD,
  profileChoices,
  profileKeyAction,
  pullProgress,
  releaseProfile,
} from "./profile-pull";

const messages = {
  ru: {
    retry: "Повторить попытку",
    pair: "Подключить заново",
    settings: "Настройки устройства",
    expanded: "Другой профиль",
    closed: "Потяните вверх или нажмите",
    hint: "Потяните до метки и отпустите для подключения. Нажмите для просмотра адреса.",
    pull: "Потяните выше",
    release: "Отпустите для подключения",
    lower: "Опустите для отмены",
    connect: "Подключиться",
    cancel: "Отмена",
    pending: "Подключение…",
  },
  en: {
    retry: "Try again",
    pair: "Pair again",
    settings: "Device settings",
    expanded: "Another profile",
    closed: "Pull up or tap",
    hint: "Pull to the mark and release to connect. Tap to preview the address.",
    pull: "Pull higher",
    release: "Release to connect",
    lower: "Pull back down to cancel",
    connect: "Connect",
    cancel: "Cancel",
    pending: "Connecting…",
  },
};

type SheetPhase = "closed" | "expanded" | "pull" | "release" | "lower";

interface ProfileLoadErrorProps {
  language: InterfaceLanguage;
  servers: readonly BridgeServer[];
  error: { title: string; detail: string; action: "retry" | "re-pair" };
  switching: boolean;
  onAction(): void;
  onSettings(): void;
  onSwitch(id: string): void;
}

export function ProfileLoadError(props: ProfileLoadErrorProps) {
  const {
    servers,
    error,
    language,
    switching,
    onAction,
    onSettings,
    onSwitch,
  } = props;
  const copy = messages[language];
  const choices = profileChoices(servers);
  const [selectedId, setSelectedId] = useState<string>();
  const selected =
    choices.find((server) => server.id === selectedId) ?? choices[0];
  const [phase, setPhase] = useState<SheetPhase>("closed");
  const expanded = phase === "expanded" || phase === "lower";
  const dragging = phase !== "closed" && phase !== "expanded";
  const armed = phase === "release";
  const start = useRef<{
    server: BridgeServer;
    expanded: boolean;
    travel: number;
  } | null>(null);
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const travel = Math.min(
    212,
    Math.max(128, (height - insets.top - insets.bottom) * 0.45),
  );
  const reduced = useReducedMotion();
  const progress = useSharedValue(0);
  const open = !!selected && (expanded || dragging || switching);
  const position = useAnimatedStyle(() => ({
    transform: [
      { translateY: -travel * (reduced ? Number(open) : progress.get()) },
    ],
  }));
  const retreat = useAnimatedStyle(() => {
    const amount = reduced ? Number(open) : progress.get();
    return {
      opacity: 1 - amount * 0.6,
      transform: [
        { translateY: reduced ? 0 : -amount * travel * 0.32 },
        { scale: reduced ? 1 : 1 - amount * 0.1 },
      ],
    };
  });
  const fill = useAnimatedStyle(() => ({
    width: `${100 * progress.get()}%`,
  }));

  const settle = useCallback(
    (show: boolean) => {
      start.current = null;
      setPhase(show ? "expanded" : "closed");
      progress.set(
        reduced ? Number(show) : withTiming(Number(show), { duration: 180 }),
      );
    },
    [progress, reduced],
  );

  useEffect(() => {
    Keyboard.dismiss();
    const app = AppState.addEventListener("change", (state) => {
      if (state !== "active") settle(false);
    });
    return () => {
      start.current = null;
      app.remove();
    };
  }, [settle]);

  useEffect(() => {
    if (!open) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!switching) settle(false);
      return true;
    });
    return () => back.remove();
  }, [open, settle, switching]);

  const move = (dy: number) => {
    const drag = start.current;
    if (!drag) return;
    const amount = pullProgress(
      dy - (drag.expanded ? drag.travel : 0),
      drag.travel,
    );
    progress.set(amount);
    setPhase(
      drag.expanded
        ? "lower"
        : amount >= CONFIRM_THRESHOLD
          ? "release"
          : "pull",
    );
  };

  const pan = usePanGesture({
    enabled: !switching && !!selected,
    runOnJS: true,
    cancelsJSResponder: true,
    activeOffsetY: [-6, 6],
    failOffsetX: [-18, 18],
    maxPointers: 1,
    onActivate: ({ translationY }) => {
      start.current = { server: selected, expanded, travel };
      move(translationY);
    },
    onUpdate: ({ translationY }) => move(translationY),
    onDeactivate: ({ translationY, canceled }) => {
      if (!start.current) return;
      const id =
        selected &&
        releaseProfile(
          start.current.server,
          selected,
          pullProgress(translationY, travel),
          canceled ||
            start.current.expanded ||
            start.current.travel !== travel ||
            switching,
        );
      settle(!!id);
      if (id) onSwitch(id);
    },
  });

  const row = useRef<ScrollViewInstance>(null);
  const offsets = useRef(new Map<string, number>());
  const choose = (server: BridgeServer) => {
    if (switching || dragging) return;
    setSelectedId(server.id);
    row.current?.scrollTo({
      x: offsets.current.get(server.id) ?? 0,
      animated: !reduced,
    });
  };
  const cancel = () => {
    if (!switching) settle(false);
  };
  const status = switching ? copy.pending : copy[phase];
  const onKeyDown = (event: KeyDownEvent) => {
    const { key, repeat, altKey, ctrlKey, metaKey, isComposing } =
      event.nativeEvent;
    if (
      !selected ||
      switching ||
      dragging ||
      repeat ||
      altKey ||
      ctrlKey ||
      metaKey ||
      isComposing
    )
      return;
    const action = profileKeyAction(key, expanded);
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    if (action === "confirm") onSwitch(selected.id);
    else if (action === "preview") settle(true);
    else if (action === "cancel") cancel();
    else {
      const delta = action === "next" ? 1 : -1;
      const index =
        (choices.indexOf(selected) + delta + choices.length) % choices.length;
      choose(choices[index]);
    }
  };
  const active = servers.find((server) => server.active);
  return (
    <View
      testID="shell-error"
      className="flex-1 overflow-hidden bg-background"
      style={{
        paddingTop: insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
      onAccessibilityEscape={cancel}
      onKeyDownCapture={(event) => {
        if (event.nativeEvent.key === "Escape") cancel();
      }}
    >
      <Animated.View
        className="flex-1"
        style={retreat}
        pointerEvents={open ? "none" : "auto"}
        accessibilityElementsHidden={open}
        importantForAccessibility={open ? "no-hide-descendants" : "auto"}
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "center",
            padding: 24,
          }}
        >
          <EmptyStatePanel>
            <View className="items-center gap-3">
              <Icon
                name="AlertTriangle"
                size={28}
                color={tokens.destructiveText}
              />
              {active ? <Text variant="caption">{active.name}</Text> : null}
              <Text
                variant="heading"
                accessibilityRole="header"
                className="text-center"
              >
                {error.title}
              </Text>
              <Text tone="muted" className="text-center">
                {error.detail}
              </Text>
              <Button
                testID={
                  error.action === "retry" ? "shell-retry" : "shell-repair"
                }
                onPress={onAction}
                disabled={open}
              >
                {error.action === "retry" ? copy.retry : copy.pair}
              </Button>
              <Button
                variant="ghost"
                testID="shell-device-settings"
                onPress={onSettings}
                disabled={open}
              >
                {copy.settings}
              </Button>
            </View>
          </EmptyStatePanel>
        </ScrollView>
      </Animated.View>
      {selected ? (
        <Animated.View
          testID="shell-profile-sheet"
          className="gap-3 border border-border bg-surface-grouped-cell px-4"
          style={[
            {
              borderTopLeftRadius: SHEET_CORNER_RADIUS,
              borderTopRightRadius: SHEET_CORNER_RADIUS,
              borderCurve: "continuous",
              marginBottom: -travel,
            },
            position,
          ]}
          accessibilityViewIsModal={open}
        >
          <GestureDetector gesture={pan}>
            <Pressable
              testID="shell-profile-handle"
              accessibilityRole="button"
              accessibilityLabel={expanded ? copy.cancel : copy.expanded}
              accessibilityHint={expanded ? undefined : copy.hint}
              accessibilityState={{ expanded, busy: switching }}
              accessibilityValue={{
                text: `${selected.name}, ${selected.origin}. ${status}`,
              }}
              disabled={switching}
              className="min-h-12 items-center justify-center gap-2 rounded-full pt-2 focus:border-2 focus:border-ring"
              onPress={() => settle(!expanded)}
              onKeyDown={onKeyDown}
            >
              <View className="h-1 w-9 rounded-full bg-foreground/30" />
              <Text
                weight="medium"
                tone={armed ? "success" : "primary"}
                accessibilityLiveRegion="polite"
              >
                {status}
              </Text>
            </Pressable>
          </GestureDetector>
          <View className="mx-4 h-1 rounded-full bg-muted">
            <Animated.View
              style={[
                fill,
                { backgroundColor: armed ? tokens.success : tokens.primary },
              ]}
              className="h-full rounded-full"
            />
            <View
              className="absolute -top-1 h-3 w-0.5 bg-foreground"
              style={{ left: `${100 * CONFIRM_THRESHOLD}%` }}
            />
          </View>
          <ScrollView
            ref={row}
            horizontal
            className="grow-0"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: "center",
              gap: 8,
            }}
          >
            {choices.map((server, index) => (
              <Button
                key={server.id}
                testID={`shell-profile-choice-${index}`}
                variant={server === selected ? "default" : "outline"}
                onLayout={(event) => {
                  offsets.current.set(server.id, event.nativeEvent.layout.x);
                }}
                accessibilityState={{
                  selected: server === selected,
                  disabled: switching || dragging,
                }}
                accessibilityLabel={`${server.name}, ${server.origin}`}
                className="max-w-48 focus:border-2 focus:border-ring"
                disabled={switching}
                onPress={() => choose(server)}
              >
                {server.name}
              </Button>
            ))}
          </ScrollView>
          <View style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
            <ScrollView
              style={{ height: travel }}
              contentContainerStyle={{
                alignItems: "center",
                gap: 8,
                paddingTop: Math.max(insets.bottom, 12),
              }}
              accessibilityElementsHidden={!open}
              importantForAccessibility={open ? "auto" : "no-hide-descendants"}
            >
              <View
                accessible
                accessibilityLiveRegion="polite"
                className="items-center gap-1"
              >
                <Text variant="heading" className="text-center">
                  {selected.name}
                </Text>
                <Text
                  mono
                  tone="muted"
                  className="text-center"
                  testID="shell-profile-origin"
                >
                  {selected.origin}
                </Text>
              </View>
              {dragging ? (
                armed ? (
                  <Text tone="muted">{copy.lower}</Text>
                ) : null
              ) : (
                <View className="flex-row flex-wrap justify-center gap-2">
                  <Button
                    variant="ghost"
                    testID="shell-profile-cancel"
                    className="focus:border-2 focus:border-ring"
                    disabled={!expanded || switching}
                    onPress={cancel}
                  >
                    {copy.cancel}
                  </Button>
                  <Button
                    testID="shell-profile-confirm"
                    className="focus:border-2 focus:border-ring"
                    loading={switching}
                    disabled={!expanded}
                    onPress={() => onSwitch(selected.id)}
                  >
                    {copy.connect}
                  </Button>
                </View>
              )}
            </ScrollView>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}
