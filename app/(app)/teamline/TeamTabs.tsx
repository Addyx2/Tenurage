"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { TEAMLINE } from "@/lib/reception/triage";
import { cn } from "@/lib/utils";

export function TeamTabs({ inbox, chat }: { inbox: number; chat: number }) {
  const pathname = usePathname();
  const tabs = [
    { href: "/teamline/inbox", label: "Inbox", n: inbox, what: "waiting" },
    { href: "/teamline/chat", label: "Chat", n: chat, what: "unread" },
    { href: "/teamline", label: "People", n: 0, what: "" },
  ];
  return (
    <nav aria-label={TEAMLINE} className="mt-4 flex w-fit gap-1 rounded-lg bg-slate-100 p-1 md:mt-6">
      {tabs.map((t) => {
        const on = t.href === "/teamline" ? pathname === t.href : pathname.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined} className={cn("flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium", on ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>
            {t.label}
            {t.n ? <span className="tabular rounded-full bg-slate-900 px-1.5 text-[11px] font-semibold leading-[18px] text-white">{t.n > 99 ? "99+" : t.n}<span className="sr-only"> {t.what}</span></span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
