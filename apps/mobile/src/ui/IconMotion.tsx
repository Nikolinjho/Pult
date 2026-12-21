import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Pressable, type PressableProps } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  useReducedMotion,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import type { IconName } from "./icon-map";
import { iconImpulse } from "./icon-impulse";

const ICON_TIME_SCALE = 2.5;
const PressContext = createContext<number | null>(null);

export function IconPressable({
  disabled,
  onPressIn,
  onHoverIn,
  onFocus,
  ...props
}: PressableProps) {
  const [count, set] = useState(0);
  const reduced = useReducedMotion();
  const play = () => {
    if (!disabled && !reduced) set((n) => n + 1);
  };
  return (
    <PressContext.Provider value={disabled ? 0 : count}>
      <Pressable
        {...props}
        disabled={disabled}
        onPressIn={(event) => {
          play();
          onPressIn?.(event);
        }}
        onHoverIn={(event) => {
          play();
          onHoverIn?.(event);
        }}
        onFocus={(event) => {
          play();
          onFocus?.(event);
        }}
      />
    </PressContext.Provider>
  );
}

export function IconMotion({
  name,
  children,
}: {
  name: IconName;
  children: ReactNode;
}) {
  const count = useContext(PressContext);
  const value = useSharedValue(0);
  const reduced = useReducedMotion();
  const { turn, scale, shift } = iconImpulse(name);
  const trigger = useCallback(() => {
    if (reduced || name === "Loading") return;
    value.set(
      withSequence(
        withTiming(1, { duration: 125 * ICON_TIME_SCALE }),
        withTiming(-0.18, { duration: 125 * ICON_TIME_SCALE }),
        withTiming(0, { duration: 145 * ICON_TIME_SCALE }),
      ),
    );
  }, [name, reduced, value]);
  useEffect(() => {
    if (count) trigger();
  }, [count, trigger]);
  const style = useAnimatedStyle(() => {
    const amplitude = value.get();
    return {
      transform: [
        { rotate: `${amplitude * turn}deg` },
        { translateX: amplitude * shift },
        { scale: 1 + amplitude * scale },
      ],
    };
  });
  if (reduced || name === "Loading") return <>{children}</>;
  return (
    <Animated.View
      style={style}
      onTouchStart={count === null ? trigger : undefined}
    >
      {children}
    </Animated.View>
  );
}
