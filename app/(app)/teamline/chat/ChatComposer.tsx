"use client";

import { useState, useTransition } from "react";
import { SendHorizontal } from "lucide-react";

import { buttonClass, inputClass } from "@/components/ui";

import { sendChatAction } from "./actions";

/** Enter sends and Shift+Enter starts a new line; on a touch screen Enter is a new line. */
export function ChatComposer({ chatId, to }: { chatId: string; to: string }) {
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [sending, start] = useTransition();
  const send = () => {
    const text = body.trim();
    if (!text || sending) return;
    setError("");
    start(async () => {
      const r = await sendChatAction(chatId, text).catch(() => ({ error: "That didn't send. Check your connection and try again." }));
      if (r.error) setError(r.error);
      // What's been typed since stays.
      else setBody((now) => (now.trim() === text ? "" : now));
    });
  };
  return (
    <form action={send} className="border-t border-slate-100 p-3">
      <div className="flex items-end gap-2">
        <textarea
          name="body"
          rows={Math.min(5, Math.max(1, body.split("\n").length))}
          maxLength={4000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || window.matchMedia("(pointer: coarse)").matches) return;
            e.preventDefault();
            send();
          }}
          placeholder={`Message ${to}`}
          aria-label={`Message ${to}`}
          className={`${inputClass} resize-none`}
        />
        <button aria-label="Send" disabled={sending || !body.trim()} className={`${buttonClass} h-[42px] shrink-0`}><SendHorizontal className="h-4 w-4" /></button>
      </div>
      {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
    </form>
  );
}
