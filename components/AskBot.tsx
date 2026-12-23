"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { Sparkles } from "lucide-react";

import { useSwarmpPanel } from "@/components/swarmp/Copilot";
import { ASSISTANT } from "@/lib/assistant";
import { cn } from "@/lib/utils";

/**
 * The way in to Swarmp: type to ask, or press its icon (or Enter on nothing) to
 * pick up the conversation. "/" jumps to it. There's one on a screen: `top` is
 * the header's, from tablets up, and it gives way to Today's own.
 */
export function AskBot({ top = false, placeholder = `Ask ${ASSISTANT} anything…`, className }: { top?: boolean; placeholder?: string; className?: string }) {
  const { ask, show, shown, live, waiting } = useSwarmpPanel();
  const pathname = usePathname();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.defaultPrevented || e.metaKey || e.ctrlKey || t?.closest("input, textarea, select, [contenteditable]") || !field.current?.offsetParent) return;
      e.preventDefault();
      field.current.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (pathname === "/swarmp" || pathname.startsWith("/swarmp/") || (top && pathname === "/today")) return null;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const text = field.current?.value.trim();
        if (!text) return show();
        field.current!.value = "";
        ask(text);
      }}
      className={cn("flex items-center gap-1.5 rounded-full border border-slate-200 bg-white text-sm transition focus-within:border-slate-900", top ? "hidden w-[300px] py-1 pl-1.5 pr-3.5 md:flex" : "py-2 pl-2.5 pr-4", top && shown && "invisible", className)}
    >
      <button type="button" onClick={show} title={`Open ${ASSISTANT}`} aria-label={waiting ? `Open ${ASSISTANT}, something is waiting for you` : `Open ${ASSISTANT}`} className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition hover:bg-slate-100">
        <Sparkles className={cn("h-4 w-4 text-ai-500", live && "animate-pulse motion-reduce:animate-none")} aria-hidden="true" />
        {waiting ? <span aria-hidden="true" className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-ai-500" /> : null}
      </button>
      <input ref={field} maxLength={2000} placeholder={placeholder} aria-label={`Ask ${ASSISTANT}`} className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-slate-500" />
      <kbd className="hidden rounded-md border border-slate-200 px-1.5 text-xs text-slate-500 md:block">/</kbd>
    </form>
  );
}
