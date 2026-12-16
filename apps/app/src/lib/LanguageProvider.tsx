import type { ReactNode } from "react";
import { useAtomValue } from "jotai";
import { languageAtom } from "./appearance/appearance-preferences";
import { LanguageContext } from "./i18n";

export function LanguageProvider({ children }: { children: ReactNode }) {
  const language = useAtomValue(languageAtom);
  return (
    <LanguageContext.Provider value={language}>
      {children}
    </LanguageContext.Provider>
  );
}
