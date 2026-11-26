import { createContext, useContext, useState, type ReactNode } from "react";

interface NavigationTab {
  tab: { id: string };
  onSelect: () => void;
}

const FilePreviewBackContext = createContext<(() => void) | null>(null);

export function useFilePreviewBack() {
  return useContext(FilePreviewBackContext);
}

export function FilePreviewBackProvider({
  activeTabId,
  tabs,
  children,
}: {
  activeTabId: string | null;
  tabs: readonly NavigationTab[];
  children: ReactNode;
}) {
  const [navigation, setNavigation] = useState<{
    activeTabId: string | null;
    history: string[];
    backTarget: string | null;
  }>({ activeTabId, history: [], backTarget: null });

  let history = navigation.history;
  if (navigation.activeTabId !== activeTabId) {
    if (
      navigation.activeTabId !== null &&
      navigation.backTarget !== activeTabId
    ) {
      history = [...history, navigation.activeTabId].slice(-30);
    }
    setNavigation({ activeTabId, history, backTarget: null });
  }

  const previousId = [...history]
    .reverse()
    .find(
      (id) => id !== activeTabId && tabs.some((entry) => entry.tab.id === id),
    );
  const previous = tabs.find((entry) => entry.tab.id === previousId);
  const goBack =
    previous === undefined
      ? null
      : () => {
          setNavigation({
            activeTabId,
            history: history.slice(0, history.lastIndexOf(previous.tab.id)),
            backTarget: previous.tab.id,
          });
          previous.onSelect();
        };

  return (
    <FilePreviewBackContext.Provider value={goBack}>
      {children}
    </FilePreviewBackContext.Provider>
  );
}
