"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { PanelLeft, SquarePen, Trash2, X } from "lucide-react";

import { ASSISTANT } from "@/lib/assistant";
import type { ChatInfo } from "@/lib/swarmp/types";
import { cn } from "@/lib/utils";

import { Composer, type ModelOption } from "./Composer";
import { Conversation } from "./Conversation";
import { Start } from "./Start";
import { useSwarmp } from "./useSwarmp";

const idIn = (path: string) => /^\/swarmp\/([\w-]+)/.exec(path)?.[1] ?? null;
const go = (id: string | null) => window.history.pushState(null, "", id ? `/swarmp/${id}` : "/swarmp");

/** Swarmp's own page: past conversations beside the one you're in. */
export function ChatPage({ name, models, past, draft }: { name: string; models: ModelOption[]; past: ChatInfo[]; draft: string }) {
  const wanted = idIn(usePathname());
  const [chats, setChats] = useState(past);
  const [listed, setListed] = useState(false);
  const [sure, setSure] = useState<string | null>(null);
  /** The conversation on screen, so the address changing for a new one doesn't open it again. */
  const on = useRef<string | null>(null);
  const swarmp = useSwarmp({
    onChat: useCallback((c: ChatInfo) => {
      on.current = c.id;
      setChats((all) => [c, ...all]);
      window.history.replaceState(null, "", `/swarmp/${c.id}`);
    }, []),
  });
  const { open, reset, chat } = swarmp;
  // The address decides which one is open, so back, forward and links all work.
  useEffect(() => {
    if (wanted === on.current) return;
    on.current = wanted;
    if (wanted) void open(wanted);
    else reset();
  }, [wanted, open, reset]);

  const pick = (id: string | null) => {
    go(id);
    setListed(false);
  };
  const remove = async (id: string) => {
    setSure(null);
    const res = await fetch(`/api/swarmp/chats/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok && res?.status !== 404) return;
    setChats((all) => all.filter((c) => c.id !== id));
    if (id === wanted) go(null);
  };

  const list = (
    <nav aria-label="Conversations" className="flex min-h-0 flex-1 flex-col">
      <div className="p-3">
        <button type="button" onClick={() => pick(null)} className="flex w-full items-center gap-2.5 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-900 transition hover:border-slate-900"><SquarePen className="h-4 w-4" /> New conversation</button>
      </div>
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
        {chats.map((c) => (
          <li key={c.id} className={cn("group flex items-center rounded-xl", c.id === wanted ? "bg-slate-100" : "hover:bg-slate-50")}>
            {sure === c.id ? (
              <div className="flex w-full items-center gap-1 px-3 py-1.5 text-sm">
                <span className="flex-1 text-slate-600">Delete it?</span>
                <button type="button" autoFocus onClick={() => remove(c.id)} className="rounded-lg px-2 py-1 font-medium text-red-700 hover:bg-red-50">Delete</button>
                <button type="button" onClick={() => setSure(null)} className="rounded-lg px-2 py-1 text-slate-600 hover:bg-slate-100">Keep</button>
              </div>
            ) : (
              <>
                <button type="button" onClick={() => pick(c.id)} aria-current={c.id === wanted ? "page" : undefined} className={cn("min-w-0 flex-1 truncate px-3 py-2 text-left text-sm", c.id === wanted ? "font-medium text-slate-900" : "text-slate-600")}>{c.title}</button>
                <button type="button" onClick={() => setSure(c.id)} aria-label={`Delete ${c.title}`} className="mr-1 rounded-lg p-1.5 text-slate-500 hover:text-red-700 lg:opacity-0 lg:focus-visible:opacity-100 lg:group-hover:opacity-100"><Trash2 className="h-4 w-4" /></button>
              </>
            )}
          </li>
        ))}
        {chats.length ? null : <li className="px-3 py-2 text-sm text-slate-500">Conversations you have are kept here. Only you can see them.</li>}
      </ul>
    </nav>
  );

  return (
    <div data-chat className="flex h-[calc(100dvh-9.25rem-env(safe-area-inset-bottom))] border-t border-line lg:h-[calc(100dvh-4.5rem)]">
      <h1 className="sr-only">{ASSISTANT}</h1>
      <div className="hidden w-64 shrink-0 flex-col border-r border-line lg:flex">{list}</div>
      {listed ? (
        <div className="fixed inset-0 z-50 flex flex-col bg-white lg:hidden">
          <div className="flex items-center justify-between border-b border-line py-2 pl-5 pr-2">
            <h2 className="text-sm font-medium">Conversations</h2>
            <button type="button" onClick={() => setListed(false)} aria-label="Close" className="p-2 text-slate-500"><X className="h-5 w-5" /></button>
          </div>
          {list}
        </div>
      ) : null}
      <section aria-label="Conversation" className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-1 border-b border-line px-2 py-1 lg:hidden">
          <button type="button" onClick={() => setListed(true)} aria-label="Conversations" className="p-2 text-slate-600"><PanelLeft className="h-5 w-5" /></button>
          <p className="min-w-0 flex-1 truncate text-center text-sm font-medium">{chat?.title ?? "New conversation"}</p>
          <button type="button" onClick={() => pick(null)} aria-label="New conversation" className="p-2 text-slate-600"><SquarePen className="h-5 w-5" /></button>
        </div>
        <Conversation swarmp={swarmp} empty={<Start swarmp={swarmp} name={name} ready={models.length > 0} />} />
        <Composer swarmp={swarmp} models={models} draft={draft} autoFocus />
      </section>
    </div>
  );
}
