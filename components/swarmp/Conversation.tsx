"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Check, CircleAlert, FileText, Film, Image as Picture, Sparkles, X } from "lucide-react";

import { buttonClass, subtleButtonClass } from "@/components/ui";
import { ASSISTANT } from "@/lib/assistant";
import type { ChatFile, ChatMessage } from "@/lib/swarmp/types";
import { cn } from "@/lib/utils";

import type { Swarmp } from "./useSwarmp";
import { Words } from "./Words";

const ICON = { photo: Picture, video: Film, pdf: FileText, document: FileText };

export function FileChip({ file, onRemove }: { file: ChatFile; onRemove?: () => void }) {
  const Icon = ICON[file.kind];
  const name = <><Icon className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" /><span className="truncate">{file.name}</span></>;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700">
      {onRemove ? name : <Link href={file.href} className="flex min-w-0 items-center gap-1.5 hover:text-slate-900">{name}</Link>}
      {onRemove ? <button type="button" onClick={onRemove} aria-label={`Take off ${file.name}`} className="-mr-1 rounded p-0.5 text-slate-500 hover:text-slate-900"><X className="h-3.5 w-3.5" /></button> : null}
    </span>
  );
}

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Proposal({ m, busy, decide }: { m: ChatMessage; busy: boolean; decide: (approve: boolean) => void }) {
  const p = m.proposal!;
  const failed = p.result && !p.result.ok;
  return (
    <div className={cn("rounded-2xl border p-4 text-sm", p.status === "pending" ? "border-ai-200 bg-ai-50/60" : "border-slate-200 bg-white")}>
      <div className="whitespace-pre-wrap break-words text-slate-900">{upper(m.body)}</div>
      {p.status === "pending" ? (
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={busy} onClick={() => decide(true)} className={cn(buttonClass, "disabled:opacity-50")}><Check className="h-4 w-4" /> Approve</button>
          <button type="button" disabled={busy} onClick={() => decide(false)} className={cn(subtleButtonClass, "disabled:opacity-50")}>Decline</button>
        </div>
      ) : (
        <p className={cn("mt-2 flex items-start gap-1.5 text-xs", failed ? "text-red-700" : "text-slate-500")}>
          {failed ? <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" /> : p.status === "approved" ? <Check className="mt-px h-3.5 w-3.5 shrink-0" /> : <X className="mt-px h-3.5 w-3.5 shrink-0" />}
          <span>
            {p.status === "declined" ? "You declined this" : (p.result?.message ?? "You approved this")}
            {p.result?.ok && p.result.href ? <> <Link href={p.result.href} className="font-medium text-slate-900 underline decoration-slate-300 underline-offset-2">Open</Link></> : null}
          </span>
        </p>
      )}
    </div>
  );
}

/** Everything said so far, what's coming in now, and what's waiting for approval. */
export function Conversation({ swarmp, empty, className }: { swarmp: Swarmp; empty: React.ReactNode; className?: string }) {
  const page = usePathname();
  const { messages, live, error, loading } = swarmp;
  const box = useRef<HTMLDivElement>(null);
  /** Keeps to the bottom as it's written, unless they've scrolled up to read. */
  const following = useRef(true);
  useEffect(() => {
    if (following.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [messages, live, error]);
  const pending = messages.filter((m) => m.proposal?.status === "pending");
  return (
    <div ref={box} onScroll={(e) => (following.current = e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight < 80)} className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain", className)}>
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-5 px-4 py-5">
        {!messages.length && !live && !loading && !error ? <div className="my-auto">{empty}</div> : null}
        {loading ? <p className="my-auto text-center text-sm text-slate-500">Opening…</p> : null}
        {messages.map((m) =>
          m.proposal ? (
            <Proposal key={m.id} m={m} busy={!!live} decide={(approve) => swarmp.decide([m.id], approve, page)} />
          ) : m.role === "user" ? (
            <div key={m.id} className="flex flex-col items-end gap-1.5">
              {m.files.length ? <div className="flex max-w-[85%] flex-wrap justify-end gap-1.5">{m.files.map((f) => <FileChip key={f.id} file={f} />)}</div> : null}
              {m.body ? <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-slate-100 px-4 py-2.5 text-sm text-slate-900">{m.body}</p> : null}
            </div>
          ) : (
            <div key={m.id} className="break-words text-sm leading-relaxed text-slate-900"><Words text={m.body} /></div>
          ),
        )}
        {pending.length > 1 && !live ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => swarmp.decide(pending.map((m) => m.id), true, page)} className={buttonClass}><Check className="h-4 w-4" /> Approve all {pending.length}</button>
            <button type="button" onClick={() => swarmp.decide(pending.map((m) => m.id), false, page)} className={subtleButtonClass}>Decline all</button>
          </div>
        ) : null}
        {live ? (
          <div className="text-sm leading-relaxed text-slate-900" aria-busy="true">
            {live.text.trim() ? <Words text={live.text} /> : null}
            {live.working || !live.text.trim() ? <p className={cn("flex items-center gap-2 text-slate-500", live.text.trim() && "mt-2.5")}><Sparkles className="h-4 w-4 animate-pulse text-ai-500 motion-reduce:animate-none" aria-hidden="true" /> {live.working ?? "Thinking"}…</p> : null}
          </div>
        ) : null}
        {error ? <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {error}</p> : null}
        <p className="sr-only" role="status">{live ? `${ASSISTANT} is answering` : pending.length ? `${pending.length} waiting for your approval` : ""}</p>
      </div>
    </div>
  );
}
