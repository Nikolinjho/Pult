import { createContext, useContext, useState, type ReactNode } from "react";

import { BrowserChromeIconButton } from "./BrowserFindBar";

interface NavigationTab {
  tab: { id: string };
  onSelect: () => void;
}

export const FilePreviewBackContext = createContext<(() => void) | null>(null);

export function useFilePreviewBack() {
  return useContext(FilePreviewBackContext);
}

export function FilePreviewTreeBackButton() {
  const goBack = useFilePreviewBack();
  return goBack ? (
    <div className="flex items-center bg-surface-raised px-3">
      <BrowserChromeIconButton
        icon="ChevronLeft"
        label="Back to files"
        onClick={goBack}
      />
    </div>
  ) : null;
}

export function FilePreviewBackProvider({
  activeTabId,
  tabs,
  onShowFiles,
  children,
}: {
  activeTabId: string | null;
  tabs: readonly NavigationTab[];
  onShowFiles?: () => void;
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
    <FilePreviewBackContext.Provider value={onShowFiles ?? goBack}>
      {children}
    </FilePreviewBackContext.Provider>
  );
}
