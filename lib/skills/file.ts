import { officeText, unzip } from "@/lib/files/words";

import { SKILL_LIMITS } from "./ready-made";

// Turns a file into a skill to look over before it's saved: a skill made for
// another AI (a SKILL.md, or the zip it comes in), or a procedure someone
// already has as notes or a Word document.

export interface LoadedSkill {
  name: string;
  about: string;
  steps: string;
  /** Said beside the form when something in the file was left behind. */
  note?: string;
}

export const SKILL_FILE_MAX = 3 * 1024 * 1024;

const one = (s: string) => s.replace(/\s+/g, " ").trim();
/** "chase-a-reference" as a person would write it. */
const spoken = (s: string) => {
  const words = one(/\s/.test(s) ? s : s.replace(/[-_]+/g, " "));
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const cut = (s: string, most: number) => (s.length <= most ? s : `${s.slice(0, most - 1).replace(/\s+\S*$/, "")}…`);

/** One line of the notes at the top of a SKILL.md, including text folded over several lines. */
function field(top: string, key: string): string {
  const m = new RegExp(`^${key}:[ \\t]*(.*(?:\\n[ \\t]+.*)*)`, "m").exec(top);
  const v = one((m?.[1] ?? "").replace(/^[|>][+-]?\s*\n/, ""));
  return /^(["']).*\1$/.test(v) ? v.slice(1, -1) : v;
}

export function skillFromText(text: string, fileName: string): LoadedSkill {
  let steps = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  let [name, about] = ["", ""];
  const top = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(steps);
  if (top) {
    name = field(top[1]!, "name");
    about = field(top[1]!, "description");
    steps = steps.slice(top[0].length).trim();
  }
  const title = /^#[ \t]+(.+)\n*/.exec(steps);
  if (title) {
    name ||= title[1]!;
    steps = steps.slice(title[0].length).trim();
  }
  name ||= fileName.replace(/^.*[/\\]/, "").replace(/\.[^.]+$/, "");
  return { name: cut(spoken(name), SKILL_LIMITS.name), about: cut(one(about), SKILL_LIMITS.about), steps };
}

export function skillFromFile(fileName: string, bytes: Uint8Array): LoadedSkill | { error: string } {
  const ext = /\.([a-z]+)$/i.exec(fileName)?.[1]?.toLowerCase() ?? "";
  let text: string | null = null;
  let note: string | undefined;
  if (ext === "docx") text = officeText(fileName, bytes);
  else if (ext === "zip" || ext === "skill") {
    try {
      const inside = [...unzip(bytes, /(^|\/)[^/]+$/, 200)].filter(([n]) => !/(^|\/)(__MACOSX\/|\.)/.test(n));
      const found = inside.filter(([n]) => /(^|\/)SKILL\.md$/i.test(n));
      if (found.length > 1) return { error: "There's more than one skill in that file. Load them one at a time." };
      if (!found.length) return { error: "There's no SKILL.md in that file, so it isn't a skill." };
      text = found[0]![1];
      if (inside.length > 1) note = "Only the instructions were loaded. The other files in it were left out, so check no step relies on them.";
    } catch {
      return { error: "That file couldn't be opened." };
    }
  } else if (["md", "markdown", "txt"].includes(ext)) {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return { error: "That file isn't plain text." };
    }
  } else return { error: "Load a text, Markdown or Word file, or a skill as a zip." };
  if (!text?.trim()) return { error: "There are no words in that file." };
  const s = skillFromText(text, fileName);
  if (!s.steps) return { error: "There are no steps in that file." };
  if (s.steps.length > SKILL_LIMITS.steps) note = `It's ${s.steps.length.toLocaleString("en-GB")} characters and a skill can be ${SKILL_LIMITS.steps.toLocaleString("en-GB")}, so shorten it before you save.`;
  return note ? { ...s, note } : s;
}
