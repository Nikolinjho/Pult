import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";

const ReasoningExpansionContext = createContext<Map<string, boolean> | null>(
  null,
);

export function TimelineReasoningExpansionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [overrides] = useState(() => new Map<string, boolean>());
  return (
    <ReasoningExpansionContext.Provider value={overrides}>
      {children}
    </ReasoningExpansionContext.Provider>
  );
}

export const TimelineCallExpansionContext = createContext<Map<
  string,
  boolean
> | null>(null);

export function useTimelineRowExpansion(
  reasoningKey: string | undefined,
  callKey: string | undefined,
) {
  const key = reasoningKey ?? callKey;
  const overrides = useContext(
    reasoningKey !== undefined
      ? ReasoningExpansionContext
      : TimelineCallExpansionContext,
  );
  const [expanded, setExpanded] = useState<boolean | null>(() =>
    key === undefined ? null : (overrides?.get(key) ?? null),
  );
  const setOverride = useCallback(
    (value: boolean) => {
      if (key !== undefined) overrides?.set(key, value);
      setExpanded(value);
    },
    [key, overrides],
  );
  return [expanded, setOverride] as const;
}
