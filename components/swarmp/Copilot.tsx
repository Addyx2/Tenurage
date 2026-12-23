"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Sparkles, SquarePen, X } from "lucide-react";

import { ASSISTANT } from "@/lib/assistant";
import type { SkillLine } from "@/lib/skills/store";
import { cn } from "@/lib/utils";

import { Composer, type ModelOption } from "./Composer";
import { Conversation } from "./Conversation";
import { SkillsContext, type UseWords } from "./Skills";
import { SkillsWindow } from "./SkillsWindow";
import { Start } from "./Start";
import { MODEL_KEY, useSwarmp } from "./useSwarmp";

interface Panel {
  /** Opens it and asks it something. */
  ask: (text: string) => void;
  /** Opens it where the conversation was left. */
  show: () => void;
  shown: boolean;
  /** It's answering. */
  live: boolean;
  /** It has proposed something that needs a yes or no. */
  waiting: boolean;
}
const PanelContext = createContext<Panel>({ ask: () => {}, show: () => {}, shown: false, live: false, waiting: false });
/** Swarmp beside the page: how the ask box and the phone's tab open it. */
export const useSwarmpPanel = () => useContext(PanelContext);

const CHAT_KEY = "swarmp-chat";
const icon = "flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900";

/**
 * Swarmp on every page, beside whatever you're looking at. The ask box opens it,
 * and on phones its tab does. The conversation carries on as you move around.
 */
export function Copilot({ name, admin, ownSkills, models, skills, className, children }: { name: string; admin: boolean; /** The plan lets the agency add its own. */ ownSkills: boolean; models: ModelOption[]; skills: SkillLine[]; className?: string; children: React.ReactNode }) {
  const page = usePathname();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const keep = useCallback((id: string | null) => {
    try {
      if (id) sessionStorage.setItem(CHAT_KEY, id);
      else sessionStorage.removeItem(CHAT_KEY);
    } catch {}
  }, []);
  const swarmp = useSwarmp({ onChat: useCallback((c: { id: string }) => keep(c.id), [keep]) });
  const { chat, live, say, open: openChat, reset } = swarmp;
  // Swarmp's own page is the whole screen already.
  const ownPage = page === "/swarmp" || page.startsWith("/swarmp/");
  const shown = open && !ownPage;

  // After a reload, the conversation that was going on is still here.
  const picked = useRef(false);
  const show = useCallback(() => {
    opener.current = document.activeElement as HTMLElement | null;
    setOpen(true);
    if (picked.current || chat) return;
    picked.current = true;
    try {
      const last = sessionStorage.getItem(CHAT_KEY);
      if (last) void openChat(last);
    } catch {}
  }, [chat, openChat]);

  const ask = useCallback(
    (text: string) => {
      picked.current = true;
      opener.current = document.activeElement as HTMLElement | null;
      setOpen(true);
      let model: string | undefined;
      try {
        model = localStorage.getItem(MODEL_KEY) ?? undefined;
      } catch {}
      void say(text, [], page, model);
    },
    [page, say],
  );

  const close = useCallback(() => setOpen(false), []);
  // Closed: back to what opened it, once that can be seen again.
  useEffect(() => {
    if (open || !opener.current) return;
    opener.current.focus();
    opener.current = null;
  }, [open]);
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, close]);

  const waiting = useMemo(() => swarmp.messages.some((m) => m.proposal?.status === "pending"), [swarmp.messages]);
  const panel = useMemo(() => ({ ask, show, shown, live: !!live, waiting }), [ask, show, shown, live, waiting]);

  // The skills window, for whichever message box asked for it.
  const [use, setUse] = useState<{ words: UseWords } | null>(null);
  const library = useMemo(() => ({ skills, browse: (words: UseWords) => setUse({ words }) }), [skills]);

  return (
    <SkillsContext.Provider value={library}>
    <PanelContext.Provider value={panel}>
      <div className={cn(className, shown && "xl:pr-[420px]")}>{children}</div>
      {shown ? (
        <aside aria-label={ASSISTANT} className="fixed inset-0 z-50 flex flex-col bg-white sm:left-auto sm:w-[420px] sm:border-l sm:border-line sm:shadow-float xl:shadow-none">
          <div className="flex items-center gap-1 border-b border-line py-2.5 pl-4 pr-2">
            <Sparkles className="h-4 w-4 shrink-0 text-ai-500" aria-hidden="true" />
            <h2 className="min-w-0 flex-1 truncate pl-1.5 text-sm font-medium text-slate-900">{chat?.title ?? ASSISTANT}</h2>
            <button type="button" className={icon} aria-label="New conversation" title="New conversation" onClick={() => (keep(null), reset())}><SquarePen className="h-[18px] w-[18px]" /></button>
            <Link href={chat ? `/swarmp/${chat.id}` : "/swarmp"} className={icon} aria-label="Open the full page" title="Open the full page"><Maximize2 className="h-[18px] w-[18px]" /></Link>
            <button type="button" className={icon} aria-label="Close" title="Close" onClick={close}><X className="h-5 w-5" /></button>
          </div>
          <Conversation swarmp={swarmp} empty={<Start swarmp={swarmp} name={name} ready={models.length > 0} />} />
          <Composer swarmp={swarmp} models={models} autoFocus />
        </aside>
      ) : null}
      {use ? <SkillsWindow skills={skills} admin={admin} canAdd={admin && ownSkills} page={page} onUse={use.words} onClose={() => setUse(null)} /> : null}
    </PanelContext.Provider>
    </SkillsContext.Provider>
  );
}
