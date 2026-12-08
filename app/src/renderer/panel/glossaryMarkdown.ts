// The Glossary tab as Markdown study notes: a term table, plus where the terms came from.
import type { GlossaryEntry, Language } from "@shared/contracts";
import { t } from "../i18n";

export interface GlossaryNotesMeta {
  language: Language;
  /** Title of the drawing the terms belong to. */
  title: string | null;
  /** Window title of the document the user was reading, if known. */
  documentHint: string | null;
  date: Date;
}

/** Pipes and line breaks would break a Markdown table row. */
const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();

export function glossaryMarkdown(entries: GlossaryEntry[], meta: GlossaryNotesMeta): string {
  const { language } = meta;
  const lines = [`# ${t(language, "glossaryNotesTitle")}${meta.title ? `: ${cell(meta.title)}` : ""}`, ""];
  if (meta.documentHint) lines.push(`- ${t(language, "glossaryNotesFrom")}: ${cell(meta.documentHint)}`);
  lines.push(`- ${t(language, "glossaryNotesDate")}: ${meta.date.toISOString().slice(0, 10)}`, "");
  lines.push("| English | 中文 |", "| --- | --- |");
  const sorted = [...entries].sort((a, b) => a.en.localeCompare(b.en, "en", { sensitivity: "base" }));
  for (const entry of sorted) lines.push(`| ${cell(entry.en)} | ${cell(entry.zh)} |`);
  lines.push("", `_${t(language, "glossaryNotesFooter")}_`, "");
  return lines.join("\n");
}

/** A safe default file name, e.g. "tujie-glossary-2026-12-07.md". */
export function glossaryFileName(date: Date): string {
  return `tujie-glossary-${date.toISOString().slice(0, 10)}.md`;
}
