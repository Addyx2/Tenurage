"use client";

import { startTransition, useActionState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";
import type { FormState } from "@/lib/form-state";

export function SignForm({ rooms, agency, action }: { rooms: string[]; agency: string; action: (prev: FormState, form: FormData) => Promise<FormState> }) {
  const [state, submit, pending] = useActionState(action, {});
  return (
    // Sent by hand, so what they've typed stays if something needs fixing.
    <form onSubmit={(e) => { e.preventDefault(); const form = new FormData(e.currentTarget); startTransition(() => submit(form)); }} className="mt-4 grid gap-5">
      <fieldset className="grid gap-3">
        <legend className="mb-3 text-sm text-slate-600">Is anything wrong or missing? A mark that isn&apos;t shown, something that doesn&apos;t work, something listed that isn&apos;t there. Leave a room blank if it&apos;s right.</legend>
        {[...rooms, ""].map((room) => (
          <div key={room || "home"}>
            <label htmlFor={`note-${room || "home"}`} className={labelClass}>{room || "Anything else"}</label>
            <input type="hidden" name="room" value={room} />
            <textarea id={`note-${room || "home"}`} name="note" rows={2} maxLength={2000} className={`mt-1 ${inputClass}`} />
          </div>
        ))}
      </fieldset>
      <label className="flex items-start gap-2.5 text-sm"><input type="checkbox" name="agree" required className="mt-0.5" /><span>I&apos;ve looked through this record. It shows the home as it was when I moved in, apart from anything I&apos;ve written above.</span></label>
      <div><label htmlFor="signedName" className={labelClass}>Type your full name to sign</label><input id="signedName" name="signedName" required maxLength={120} autoComplete="name" className={`mt-1 ${inputClass}`} /></div>
      {state.error ? <p role="alert" className="text-sm text-red-700">{state.error}</p> : null}
      <div><button disabled={pending} className={`${buttonClass} w-full py-3 sm:w-auto`}>{pending ? "Signing…" : "Sign it"}</button></div>
      <p className="text-xs text-slate-500">{agency} sees your name, what you&apos;ve written, the time, and your internet address and browser, which help show it was you. You can&apos;t change it after you sign.</p>
    </form>
  );
}
