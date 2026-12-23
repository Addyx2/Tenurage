"use client";

import { useActionState, useEffect, useId, useState, useTransition } from "react";
import { FileUp } from "lucide-react";

import { buttonClass, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { ASSISTANT } from "@/lib/assistant";
import type { LoadedSkill } from "@/lib/skills/file";
import { SKILL_LIMITS as limits, SKILL_PAGES } from "@/lib/skills/ready-made";

import { loadSkillAction, saveSkillAction, type FormState } from "@/app/(app)/skills/actions";

// What lib/skills/file.ts can read.
const FILES = ".md,.markdown,.txt,.docx,.zip,.skill";

/** Writes a new skill, or changes the one `skill` names. With `onSaved` it stays where it is. */
export function SkillForm({ skill, initial, onSaved }: { skill?: string; initial?: { name: string; about: string; steps: string; pages: string[] }; onSaved?: (name: string) => void }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveSkillAction, {});
  const [loaded, setLoaded] = useState<{ at: number; attempt?: number; skill?: LoadedSkill; error?: string }>({ at: 0 });
  const [loading, load] = useTransition();
  const id = useId();
  useEffect(() => {
    if (state.saved) onSaved?.(state.saved.name);
  }, [state.saved, onSaved]);
  // Whichever is newer: the file they loaded, or what they tried to save.
  const file = loaded.attempt === state.attempt ? loaded.skill : undefined;
  const v = (k: "name" | "about" | "steps") => file?.[k] ?? state.values?.[k] ?? initial?.[k] ?? "";
  const pages = state.pages ?? initial?.pages ?? [];
  const input = `mt-1 ${inputClass}`;
  return (
    <form action={action} key={`${state.attempt ?? 0}-${loaded.at}`} className="max-w-3xl space-y-5">
      {onSaved ? <input type="hidden" name="stay" value="1" /> : null}
      {skill ? null : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <label className={`${subtleButtonClass} cursor-pointer focus-within:ring-2 focus-within:ring-slate-900`}>
            <FileUp className="h-4 w-4" aria-hidden="true" /> {loading ? "Loading…" : "Load from a file"}
            <input
              type="file"
              accept={FILES}
              disabled={loading}
              className="sr-only"
              onChange={(e) => {
                const picked = e.target.files?.[0];
                e.target.value = "";
                if (!picked) return;
                load(async () => {
                  const form = new FormData();
                  form.set("file", picked);
                  const r = await loadSkillAction(form).catch(() => ({ error: "That file couldn't be loaded. Try again." }));
                  setLoaded((was) => ("error" in r ? { ...was, error: r.error } : { at: was.at + 1, attempt: state.attempt, skill: r }));
                });
              }}
            />
          </label>
          <p className="text-xs text-slate-500">Notes, a Word document, or a skill made for another AI. You can change it before you save.</p>
          {loaded.error ? <p role="alert" className="w-full text-sm text-red-700">{loaded.error}</p> : null}
          {file?.note ? <p role="status" className="w-full text-sm text-amber-800">{file.note}</p> : null}
        </div>
      )}
      {skill ? <input type="hidden" name="skill" value={skill} /> : null}
      <div><label className={labelClass} htmlFor={`${id}-name`}>Name</label><input id={`${id}-name`} name="name" required maxLength={limits.name} defaultValue={v("name")} placeholder="Chase a reference" className={input} /></div>
      <div>
        <label className={labelClass} htmlFor={`${id}-about`}>What it&apos;s for, and when to use it</label>
        <textarea id={`${id}-about`} name="about" required rows={2} maxLength={limits.about} defaultValue={v("about")} placeholder="Chases an employer or landlord who hasn't sent a reference back." className={input} aria-describedby={`${id}-about-help`} />
        <p id={`${id}-about-help`} className="mt-1 text-xs text-slate-500">{ASSISTANT} reads this to know when the skill fits.</p>
      </div>
      <div>
        <label className={labelClass} htmlFor={`${id}-steps`}>What to do</label>
        <textarea id={`${id}-steps`} name="steps" required rows={16} maxLength={limits.steps} defaultValue={v("steps")} placeholder={"1. Find the applicant and see what's still missing.\n2. Write a short, polite email asking for it by Friday.\n3. Add a reminder to the Calendar for Friday at 10:00.\n\nNever say why the applicant is moving."} className={`${input} leading-relaxed`} aria-describedby={`${id}-steps-help`} />
        <p id={`${id}-steps-help`} className="mt-1 text-xs text-slate-500">Write it as you&apos;d explain it to someone new: the steps in order, then anything they must never do. It can use anything in Tenurage, and the email and calendar of whoever is asking, if they&apos;ve connected them.</p>
      </div>
      <fieldset>
        <legend className={labelClass}>Offer it on</legend>
        <p className="mt-1 text-xs text-slate-500">It works everywhere. These are the pages where {ASSISTANT} suggests it.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {Object.entries(SKILL_PAGES).map(([k, label]) => (
            <label key={k} className="cursor-pointer rounded-full border border-slate-200 px-3.5 py-2 text-sm text-slate-700 transition focus-within:ring-2 focus-within:ring-slate-900 hover:border-slate-900 has-checked:border-slate-900 has-checked:bg-slate-900 has-checked:text-white">
              <input type="checkbox" name="pages" value={k} defaultChecked={pages.includes(k)} className="sr-only" />{label}
            </label>
          ))}
        </div>
      </fieldset>
      {state.error ? <p role="alert" className="text-sm text-red-700">{state.error}</p> : null}
      <button type="submit" disabled={pending} className={buttonClass}>{pending ? "Saving…" : skill ? "Save changes" : "Add skill"}</button>
    </form>
  );
}
