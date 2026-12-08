import type { Language } from "@shared/contracts";
import en from "./en.json";
import zh from "./zh.json";

export type MessageKey = keyof typeof en;

// zh must have exactly the same keys as en; this line fails to compile otherwise.
const catalogs: Record<Language, Record<MessageKey, string>> = { en, zh };

/** Looks up a UI string. `{name}` placeholders are filled from `params`. */
export function t(language: Language, key: MessageKey, params?: Record<string, string | number>): string {
  const text = catalogs[language][key];
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}
