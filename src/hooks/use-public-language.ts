import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

import {
  applyDocumentLocale,
  getStoredPublicLanguage,
  setStoredPublicLanguage,
  type SupportedLanguage,
} from "@/lib/preferences";

export function usePublicLanguage(): [
  SupportedLanguage,
  Dispatch<SetStateAction<SupportedLanguage>>,
] {
  const [language, setLanguage] = useState<SupportedLanguage>("en");
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    setLanguage(getStoredPublicLanguage());
    setInitialized(true);
  }, []);

  useEffect(() => {
    if (!initialized) return;
    applyDocumentLocale(language, "UTC");
    setStoredPublicLanguage(language);
  }, [initialized, language]);

  return [language, setLanguage];
}
