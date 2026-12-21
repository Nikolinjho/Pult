import { createContext, useContext, useState, type ReactNode } from "react";

import { useTranslate } from "@/lib/i18n";
import { BrowserChromeIconButton } from "./BrowserFindBar";

interface NavigationTab {
  tab: { id: string };
  onSelect: () => void;
}

interface FilePreviewBackAction {
  label: string;
  run: () => void;
}

export const FilePreviewBackContext =
  createContext<FilePreviewBackAction | null>(null);

export function useFilePreviewBack() {
  return useContext(FilePreviewBackContext);
}

export function FilePreviewBackBar() {
  const back = useFilePreviewBack();
  return back ? (
    <div className="flex items-center bg-surface-raised px-3">
      <BrowserChromeIconButton
        icon="ChevronLeft"
        label={back.label}
        onClick={back.run}
      />
    </div>
  ) : null;
}

export function FilePreviewBackProvider({
  activeTabId,
  tabs,
  onShowFiles,
  preferredHistoryTabId,
  children,
}: {
  activeTabId: string | null;
  tabs: readonly NavigationTab[];
  onShowFiles?: () => void;
  preferredHistoryTabId?: string;
  children: ReactNode;
}) {
  const t = useTranslate();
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
  let back: FilePreviewBackAction | null = null;
  if (
    onShowFiles !== undefined &&
    (previous === undefined || previous.tab.id !== preferredHistoryTabId)
  ) {
    back = { label: t("Back to files"), run: onShowFiles };
  } else if (previous !== undefined) {
    back = {
      label: t("Back"),
      run: () => {
        setNavigation({
          activeTabId,
          history: history.slice(0, history.lastIndexOf(previous.tab.id)),
          backTarget: previous.tab.id,
        });
        previous.onSelect();
      },
    };
  }

  return (
    <FilePreviewBackContext.Provider value={back}>
      {children}
    </FilePreviewBackContext.Provider>
  );
}
