"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { Sparkles } from "lucide-react";

import { useAskSwarmp } from "@/components/swarmp/Copilot";
import { ASSISTANT } from "@/lib/assistant";
import { cn } from "@/lib/utils";

/** A box that asks Swarmp and opens the answer beside the page. "/" jumps to it. `top` is the one in the header on wide screens. */
export function AskBot({ top = false, placeholder = `Ask ${ASSISTANT} anything…`, className }: { top?: boolean; placeholder?: string; className?: string }) {
  const ask = useAskSwarmp();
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
  if (pathname.startsWith("/swarmp")) return null;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const text = field.current?.value.trim();
        if (!text) return;
        field.current!.value = "";
        ask(text);
      }}
      className={cn("flex items-center gap-2.5 rounded-full border border-slate-200 bg-white text-sm transition focus-within:border-slate-900", top ? "hidden w-[300px] px-3.5 py-2 xl:flex" : "px-4 py-3", className)}
    >
      <Sparkles className="h-4 w-4 shrink-0 text-ai-500" aria-hidden="true" />
      <input ref={field} required maxLength={2000} placeholder={placeholder} aria-label={`Ask ${ASSISTANT}`} className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-slate-500" />
      {top ? <kbd className="rounded-md border border-slate-200 px-1.5 text-xs text-slate-500">/</kbd> : null}
    </form>
  );
}
