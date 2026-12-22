"use client";

import { useState } from "react";
import { MessageSquareText, Phone } from "lucide-react";
import { useFormStatus } from "react-dom";

import { buttonClass, inputClass, subtleButtonClass } from "@/components/ui";

import { callPersonAction, textPersonAction } from "./actions";

/** Write a message, then have Swarmp Push text it or ring and read it out. */
export function Composer({ person, name, first, draft, canText, canCall }: { person: string; name: string; first: string; draft: string; canText: boolean; canCall: boolean }) {
  const [body, setBody] = useState(draft);
  return (
    <form className="space-y-3">
      <input type="hidden" name="person" value={person} />
      <input type="hidden" name="name" value={name} />
      <textarea name="body" rows={3} maxLength={500} required value={body} onChange={(e) => setBody(e.target.value)} placeholder={`What should ${first} know?`} aria-label={`Message for ${first}`} className={inputClass} />
      <Buttons empty={!body.trim()} canText={canText} canCall={canCall} />
      {canCall ? (
        <>
          {canText ? <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" name="textIfMissed" defaultChecked /> If a call isn&apos;t heard, text it instead</label> : null}
          <p className="text-xs text-slate-500">On a call, Swarmp Push says it&apos;s automated and who it&apos;s from, reads your message once they press 1, and writes down their answer. Please don&apos;t use calls for marketing: the law needs their consent first.</p>
        </>
      ) : <p className="text-xs text-slate-500">Swarmp Push can&apos;t ring this number. It rings ordinary UK numbers only.</p>}
      {canText ? null : <p className="text-xs text-slate-500">It isn&apos;t a UK mobile, so it can&apos;t be texted.</p>}
    </form>
  );
}

function Buttons({ empty, canText, canCall }: { empty: boolean; canText: boolean; canCall: boolean }) {
  const { pending, action } = useFormStatus();
  return (
    <div className="flex flex-wrap gap-2">
      <button formAction={textPersonAction} disabled={pending || empty || !canText} className={buttonClass}><MessageSquareText className="h-4 w-4" /> {pending && action === textPersonAction ? "Sending…" : "Text"}</button>
      <button formAction={callPersonAction} disabled={pending || empty || !canCall} className={subtleButtonClass}><Phone className="h-4 w-4" /> {pending && action === callPersonAction ? "Ringing…" : "Call"}</button>
    </div>
  );
}
