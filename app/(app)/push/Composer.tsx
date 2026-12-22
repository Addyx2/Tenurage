"use client";

import { useState } from "react";
import { MessageSquareText, Phone } from "lucide-react";
import { useFormStatus } from "react-dom";

import { buttonClass, inputClass, subtleButtonClass } from "@/components/ui";

import { callPersonAction, textPersonAction } from "./actions";

/** Write a message, then have Swarmp Push text it or ring and read it out. */
export function Composer({ person, name, first, draft, canText, canCall, marketing }: { /** They've agreed to marketing texts, or null for a colleague. */ marketing: boolean | null; person: string; name: string; first: string; draft: string; canText: boolean; canCall: boolean }) {
  const [body, setBody] = useState(draft);
  const [notMarketing, setNotMarketing] = useState(marketing === null);
  return (
    <form className="space-y-3">
      <input type="hidden" name="person" value={person} />
      <input type="hidden" name="name" value={name} />
      <textarea name="body" rows={3} maxLength={500} required value={body} onChange={(e) => setBody(e.target.value)} placeholder={`What should ${first} know?`} aria-label={`Message for ${first}`} className={inputClass} />
      {marketing === null ? null : (
        <div className="text-sm text-slate-600">
          <label className="flex items-center gap-2"><input type="checkbox" name="notMarketing" checked={notMarketing} onChange={(e) => setNotMarketing(e.target.checked)} /> This isn&apos;t marketing</label>
          <p className="mt-1 text-xs text-slate-500">Marketing promotes a home or your services. {marketing ? `${first} agreed to it by text, but calls can't be marketing.` : `${first} hasn't agreed to it, so only tick this for something they're already dealing with you about.`}</p>
        </div>
      )}
      <Buttons empty={!body.trim()} canText={canText && (notMarketing || !!marketing)} canCall={canCall && notMarketing} />
      {canCall ? (
        <>
          {canText ? <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" name="textIfMissed" defaultChecked /> If a call isn&apos;t heard, text it instead</label> : null}
          <p className="text-xs text-slate-500">On a call, Swarmp Push says it&apos;s automated and who it&apos;s from, reads your message once they press 1, and writes down their answer.</p>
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
