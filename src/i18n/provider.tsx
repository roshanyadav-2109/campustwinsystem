"use client";
import { createContext, useContext, useMemo } from "react";
import { getDictionary, type Locale } from "./index";
import { makeT, instWord, type InstWord, type TFunction } from "./translate";

type Ctx = { locale: Locale; t: TFunction; inst: InstWord };
const I18nContext = createContext<Ctx | null>(null);

export function I18nProvider({ locale, edition, children }: { locale: Locale; edition?: string | null; children: React.ReactNode }) {
  const value = useMemo<Ctx>(() => ({ locale, t: makeT(getDictionary(locale), edition), inst: instWord(edition) }), [locale, edition]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}

export function useT() {
  return useI18n().t;
}

/** "school", "college" or "university" for the signed-in institution. */
export function useInst() {
  return useI18n().inst;
}
