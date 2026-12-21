import { createContext, useContext } from "react";
import { getUiPreferenceDefault, type InterfaceLanguage } from "@pult/domain";

export const LanguageContext = createContext<InterfaceLanguage>(
  getUiPreferenceDefault("appearance.language"),
);

export function useLanguage() {
  return useContext(LanguageContext);
}
