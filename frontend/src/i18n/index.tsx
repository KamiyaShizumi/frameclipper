// SPDX-License-Identifier: GPL-3.0-or-later

import { createContext, useContext } from "react";
import type { Locale } from "../core/contract.ts";
import { en } from "./en.ts";
import { zhCN, type Dictionary } from "./zh-CN.ts";

export function getDictionary(locale: Locale): Dictionary {
  return locale === "en" ? en : zhCN;
}

export const I18nContext = createContext<{ locale: Locale; t: Dictionary }>({
  locale: "zh-CN",
  t: zhCN,
});

export function useI18n(): { locale: Locale; t: Dictionary } {
  return useContext(I18nContext);
}

export type { Dictionary };
