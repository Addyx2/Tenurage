"use client";

import { useActionState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";
import { ASSISTANT } from "@/lib/assistant";
import { SKILL_PAGES } from "@/lib/skills/ready-made";

import { saveSkillAction, type FormState } from "./actions";

/** Writes a new skill, or changes the one `skill` names. */
export function SkillForm({ skill, initial, limits }: { skill?: string; initial?: { name: string; about: string; steps: string; pages: string[] }; limits: { name: number; about: number; steps: number } }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveSkillAction, {});
  const v = (k: "name" | "about" | "steps") => state.values?.[k] ?? initial?.[k] ?? "";
  const pages = state.pages ?? initial?.pages ?? [];
  const input = `mt-1 ${inputClass}`;
  return (
    <form action={action} key={state.attempt} className="max-w-3xl space-y-5">
      {skill ? <input type="hidden" name="skill" value={skill} /> : null}
      <div><label className={labelClass} htmlFor="name">Name</label><input id="name" name="name" required maxLength={limits.name} defaultValue={v("name")} placeholder="Chase a reference" className={input} /></div>
      <div>
        <label className={labelClass} htmlFor="about">What it&apos;s for, and when to use it</label>
        <textarea id="about" name="about" required rows={2} maxLength={limits.about} defaultValue={v("about")} placeholder="Chases an employer or landlord who hasn't sent a reference back." className={input} aria-describedby="about-help" />
        <p id="about-help" className="mt-1 text-xs text-slate-500">{ASSISTANT} reads this to know when the skill fits.</p>
      </div>
      <div>
        <label className={labelClass} htmlFor="steps">What to do</label>
        <textarea id="steps" name="steps" required rows={16} maxLength={limits.steps} defaultValue={v("steps")} placeholder={"1. Find the applicant and see what's still missing.\n2. Write a short, polite email asking for it by Friday.\n3. Add a reminder to the Calendar for Friday at 10:00.\n\nNever say why the applicant is moving."} className={`${input} leading-relaxed`} aria-describedby="steps-help" />
        <p id="steps-help" className="mt-1 text-xs text-slate-500">Write it as you&apos;d explain it to someone new: the steps in order, then anything they must never do. It can use anything in Tenurage, and the email and calendar of whoever is asking, if they&apos;ve connected them.</p>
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
