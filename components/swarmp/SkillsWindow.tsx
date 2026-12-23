"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Plus, Search, X } from "lucide-react";

import { skillStepsAction } from "@/app/(app)/skills/actions";
import { buttonClass, inputClass, subtleButtonClass } from "@/components/ui";
import { ASSISTANT } from "@/lib/assistant";
import type { SkillLine } from "@/lib/skills/store";

import { SkillForm } from "./SkillForm";
import { askFor, forPage, type UseWords } from "./Skills";

/** Find, read, use and add skills without leaving the conversation. */
export function SkillsWindow({ skills, admin, canAdd, page, onUse, onClose }: { skills: SkillLine[]; admin: boolean; canAdd: boolean; page: string; onUse: UseWords; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [find, setFind] = useState("");
  const [reading, setReading] = useState<SkillLine | null>(null);
  const [adding, setAdding] = useState(false);
  const [steps, setSteps] = useState<string | null | undefined>();
  useEffect(() => {
    const el = box.current;
    if (el && !el.open) el.showModal();
  }, []);
  useEffect(() => {
    if (!reading) return;
    let still = true;
    setSteps(undefined);
    skillStepsAction(reading.key).then((s) => still && setSteps(s), () => still && setSteps(null));
    return () => {
      still = false;
    };
  }, [reading]);

  const use = (s: Pick<SkillLine, "name">) => {
    onClose();
    onUse(askFor(s));
  };
  const words = find.trim().toLowerCase().split(/\s+/);
  const { here, rest } = forPage(skills, page);
  const shown = [...here, ...rest].filter((s) => words.every((w) => `${s.name} ${s.about}`.toLowerCase().includes(w)));
  const back = reading || adding;
  return (
    <dialog
      ref={box}
      aria-label="Skills"
      onClose={onClose}
      onClick={(e) => e.target === box.current && !adding && onClose()}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // Only this closes, not the panel behind it.
        e.preventDefault();
        onClose();
      }}
      className="m-auto h-[min(44rem,calc(100dvh-2rem))] w-[min(42rem,calc(100vw-2rem))] max-w-none overflow-hidden rounded-3xl bg-white p-0 text-left shadow-pop backdrop:bg-slate-900/40"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 px-5 pb-3 pt-4">
          {back ? <button type="button" aria-label="All skills" onClick={() => (setReading(null), setAdding(false))} className="-ml-2 flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"><ArrowLeft className="h-[18px] w-[18px]" /></button> : null}
          <h2 className="min-w-0 flex-1 truncate text-lg font-medium text-slate-900">{reading?.name ?? (adding ? "Add a skill" : "Skills")}</h2>
          {canAdd && !back ? <button type="button" onClick={() => setAdding(true)} className={subtleButtonClass}><Plus className="h-4 w-4" aria-hidden="true" /> Add a skill</button> : null}
          <button type="button" aria-label="Close" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"><X className="h-5 w-5" /></button>
        </div>
        {adding ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-1"><SkillForm onSaved={(name) => use({ name })} /></div>
        ) : reading ? (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
              <p className="text-sm text-slate-500">{reading.about}</p>
              <h3 className="mt-5 text-sm font-medium text-slate-500">What {ASSISTANT} does</h3>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800">{steps ?? (steps === null ? "This skill couldn't be opened. It may have been turned off." : "Opening…")}</p>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
              {admin ? <Link href={`/skills/${reading.key}?edit=1`} onClick={onClose} className={subtleButtonClass}>Change it</Link> : null}
              <button type="button" onClick={() => use(reading)} className={buttonClass}>Use it</button>
            </div>
          </>
        ) : (
          <>
            <div className="relative px-5 pb-3">
              <Search className="pointer-events-none absolute left-8 top-1/2 h-4 w-4 -translate-y-[calc(50%+6px)] text-slate-500" aria-hidden="true" />
              <input type="search" autoFocus value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search skills" aria-label="Search skills" className={`${inputClass} pl-9`} />
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
              {shown.map((s) => (
                <li key={s.key} className="flex items-center gap-2 rounded-2xl pr-3 hover:bg-slate-50">
                  <button type="button" onClick={() => setReading(s)} className="min-w-0 flex-1 rounded-2xl px-3 py-2.5 text-left">
                    <span className="block text-sm font-medium text-slate-900">{s.name}</span>
                    <span className="line-clamp-2 text-sm text-slate-500">{s.about}</span>
                  </button>
                  <button type="button" onClick={() => use(s)} aria-label={`Use ${s.name}`} className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-sm text-slate-700 hover:border-slate-900">Use</button>
                </li>
              ))}
              {shown.length ? null : <li className="px-3 py-6 text-center text-sm text-slate-500">{skills.length ? "No skill matches that." : "No skills are turned on."}{admin ? "" : " An admin can add one."}</li>}
            </ul>
          </>
        )}
      </div>
    </dialog>
  );
}
