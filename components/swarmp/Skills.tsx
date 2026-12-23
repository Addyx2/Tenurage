"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { BookOpen } from "lucide-react";

import type { SkillLine } from "@/lib/skills/store";
import { cn } from "@/lib/utils";

/** Takes the start of a message that asks for a skill. */
export type UseWords = (words: string) => void;
/** The skills that are on, and the window for finding, reading and adding them, wherever Swarmp is. */
export const SkillsContext = createContext<{ skills: SkillLine[]; browse: (use: UseWords) => void }>({ skills: [], browse: () => {} });
export const useSkills = () => useContext(SkillsContext);
export const askFor = (s: Pick<SkillLine, "name">) => `Use the “${s.name}” skill. `;

/** Those offered on this page come first. */
export const forPage = (skills: SkillLine[], page: string) => {
  const area = page.split("/")[1] ?? "";
  const here = skills.filter((s) => s.pages.includes(area));
  return { here, rest: skills.filter((s) => !here.includes(s)) };
};
export const skillsHere = (skills: SkillLine[], page: string) => forPage(skills, page).here;

/** Beside the paperclip: picks a skill, and starts the message with it. */
export function SkillPicker({ page, className, onPick }: { page: string; className: string; onPick: UseWords }) {
  const { skills, browse } = useSkills();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const { here, rest } = forPage(skills, page);
  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        // Only the list closes, not the panel it's in.
        e.preventDefault();
        setOpen(false);
        button.current?.focus();
      }}
    >
      <button ref={button} type="button" title="Use a skill" aria-label="Use a skill" aria-expanded={open} onClick={() => setOpen(!open)} className={cn(className, open && "bg-slate-100")}><BookOpen className="h-[18px] w-[18px]" aria-hidden="true" /></button>
      {open ? (
        <div className="absolute bottom-11 left-0 z-10 w-72 max-w-[calc(100vw-5rem)] rounded-2xl border border-slate-200 bg-white p-1.5 shadow-pop">
          <ul className="max-h-72 overflow-y-auto">
            {[...here, ...rest].map((s) => (
              <li key={s.key}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onPick(askFor(s));
                  }}
                  className="w-full rounded-xl px-3 py-2 text-left hover:bg-slate-50"
                >
                  <span className="block text-sm font-medium text-slate-900">{s.name}</span>
                  <span className="line-clamp-2 text-xs text-slate-500">{s.about}</span>
                </button>
              </li>
            ))}
            {skills.length ? null : <li className="px-3 py-2 text-sm text-slate-500">No skills are turned on.</li>}
          </ul>
          <button type="button" onClick={() => (setOpen(false), browse(onPick))} className="mt-1 block w-full border-t text-left border-slate-100 px-3 pb-1.5 pt-2.5 text-sm text-slate-700 hover:text-slate-900">Search, read or add skills</button>
        </div>
      ) : null}
    </div>
  );
}
