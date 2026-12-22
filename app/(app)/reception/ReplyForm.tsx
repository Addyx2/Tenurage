"use client";

import { useState } from "react";
import { Mail } from "lucide-react";

import { buttonClass, inputClass, subtleButtonClass } from "@/components/ui";

import { sendReplyAction } from "./actions";

/** Checks and sends a reply: as a text from the agency's number, or in the person's own email. */
export function ReplyForm({ id, draft, canText, email, agency }: { id: string; draft: string; canText: boolean; email: string | null; agency: string }) {
  const [body, setBody] = useState(draft);
  const [sending, setSending] = useState(false);
  return (
    <form action={sendReplyAction} onSubmit={() => setSending(true)}>
      <input type="hidden" name="enquiryId" value={id} />
      <textarea name="body" rows={6} maxLength={600} required value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a reply…" aria-label="Reply" className={inputClass} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {canText ? <button disabled={sending || !body.trim()} className={buttonClass}>{sending ? "Sending…" : "Send text"}</button> : null}
        {email ? <a href={`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Your enquiry to ${agency}`)}&body=${encodeURIComponent(body)}`} className={canText ? subtleButtonClass : buttonClass}><Mail className="h-4 w-4" /> Open in email</a> : null}
        <span className="ml-auto text-xs text-slate-500">{body.length}/600</span>
      </div>
      {email && !canText ? <p className="mt-2 text-xs text-slate-500">This opens your own email with the reply in it. Mark the enquiry done once you&apos;ve sent it.</p> : null}
    </form>
  );
}
