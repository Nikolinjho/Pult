import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  experimental_useUiPreference as useUiPreference,
  useSdk,
  type PluginBrowserPultSdk,
} from "@pult/plugin-sdk/app";
import { featureNewBaseline, type FeatureCatalogDeclaration } from "./model";

type Listener = () => void;

function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => value,
    set(next: T) {
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

interface DeclarationsState {
  declarations: readonly FeatureCatalogDeclaration[] | null;
  sections: readonly string[];
  error: string | null;
}

const EMPTY_DECLARATIONS: DeclarationsState = {
  declarations: null,
  sections: [],
  error: null,
};

const declarationsStore = createStore<DeclarationsState>(EMPTY_DECLARATIONS);
let declarationsRequest: Promise<void> | null = null;

function loadDeclarations(sdk: PluginBrowserPultSdk): Promise<void> {
  declarationsRequest ??= sdk.system.experimental_features
    .list()
    .then(
      (catalog) =>
        declarationsStore.set({
          declarations: catalog.features,
          sections: catalog.sections,
          error: null,
        }),
      (error: unknown) =>
        declarationsStore.set({
          ...declarationsStore.get(),
          error: error instanceof Error ? error.message : String(error),
        }),
    )
    .finally(() => {
      declarationsRequest = null;
    });
  return declarationsRequest;
}

export function useFeatureDeclarations(options: { refresh: boolean }): {
  declarations: readonly FeatureCatalogDeclaration[] | null;
  sections: readonly string[];
  error: string | null;
  reload: () => void;
} {
  const sdk = useSdk();
  const state = useSyncExternalStore(
    declarationsStore.subscribe,
    declarationsStore.get,
    declarationsStore.get,
  );
  const missing = state.declarations === null;
  useEffect(() => {
    if (options.refresh || missing) void loadDeclarations(sdk);
  }, [missing, options.refresh, sdk]);
  const reload = useCallback(() => void loadDeclarations(sdk), [sdk]);
  return {
    declarations: state.declarations,
    sections: state.sections,
    error: state.error,
    reload,
  };
}

const pendingExploredStore = createStore<ReadonlyMap<string, boolean>>(
  new Map(),
);

function setPending(id: string, value: boolean | null): void {
  const next = new Map(pendingExploredStore.get());
  if (value === null) next.delete(id);
  else next.set(id, value);
  pendingExploredStore.set(next);
}

export function useExploredFeatures(): {
  explored: ReadonlySet<string>;
  setExplored: (id: string, value: boolean) => void;
} {
  const sdk = useSdk();
  const stored = useUiPreference("features.explored");
  const pending = useSyncExternalStore(
    pendingExploredStore.subscribe,
    pendingExploredStore.get,
    pendingExploredStore.get,
  );
  const storedSet = useMemo(
    () => new Set(Array.isArray(stored) ? stored : []),
    [stored],
  );
  useEffect(() => {
    for (const [id, value] of pending) {
      if (storedSet.has(id) === value) setPending(id, null);
    }
  }, [pending, storedSet]);
  const explored = useMemo(() => {
    const next = new Set(storedSet);
    for (const [id, value] of pending) {
      if (value) next.add(id);
      else next.delete(id);
    }
    return next;
  }, [pending, storedSet]);
  const setExplored = useCallback(
    (id: string, value: boolean) => {
      setPending(id, value);
      sdk.system.experimental_features
        .setExplored({ id, explored: value })
        .catch(() => setPending(id, null));
    },
    [sdk],
  );
  return { explored, setExplored };
}

const openedBaselineStore = createStore<number | null>(null);

export async function recordPanelOpened(
  sdk: PluginBrowserPultSdk,
  now: Date = new Date(),
): Promise<void> {
  const { preferences } = await sdk.system.uiPreferences.list();
  const entry = preferences["features.lastOpenedAt"];
  openedBaselineStore.set(featureNewBaseline(entry.value, now.getTime()));
  await sdk.system.uiPreferences.set({
    key: "features.lastOpenedAt",
    expectedRevision: entry.revision,
    value: now.toISOString(),
  });
}

export function useNewBaseline(options: { panelSession: boolean }): number {
  const lastOpenedAt = useUiPreference("features.lastOpenedAt");
  const opened = useSyncExternalStore(
    openedBaselineStore.subscribe,
    openedBaselineStore.get,
    openedBaselineStore.get,
  );
  const [mountedAt] = useState(() => Date.now());
  const stored = typeof lastOpenedAt === "string" ? lastOpenedAt : null;
  const live = useMemo(
    () => featureNewBaseline(stored, mountedAt),
    [mountedAt, stored],
  );
  return options.panelSession && opened !== null ? opened : live;
}

export function resetFeatureStoresForTest(): void {
  declarationsStore.set(EMPTY_DECLARATIONS);
  pendingExploredStore.set(new Map());
  openedBaselineStore.set(null);
  declarationsRequest = null;
}
