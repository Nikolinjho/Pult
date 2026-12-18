import { createContext, useContext } from "react";

export const DiffLanguageContext = createContext<"en" | "ru">("en");

export function useDiffLanguage() {
  return useContext(DiffLanguageContext);
}
