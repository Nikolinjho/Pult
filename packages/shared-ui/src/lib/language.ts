import { createContext, useContext } from "react";

export type InterfaceLanguage = "en" | "ru";

export const LanguageContext = createContext<InterfaceLanguage>("en");

export function useLanguage() {
  return useContext(LanguageContext);
}
