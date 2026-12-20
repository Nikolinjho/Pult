import { createContext, useContext, type ReactNode } from "react";
import { experimental_useUiPreference } from "@pult/plugin-sdk/app";

const Russian = createContext(false);

export function UsageLanguage({ children }: { children: ReactNode }) {
  const language = experimental_useUiPreference("appearance.language");
  return (
    <Russian.Provider value={language === "ru"}>{children}</Russian.Provider>
  );
}

export function useRussian() {
  return useContext(Russian);
}
