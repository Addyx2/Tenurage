"use client";

import { ASSISTANT } from "@/lib/assistant";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, ConciergeBell, Eye, FileText, Home, MessageSquare, Plug, Settings, ShieldCheck, Sparkles, Upload, Users } from "lucide-react";

import { CATEGORIES } from "@/lib/compliance";
import { cn } from "@/lib/utils";

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`) || (href === "/today" && pathname.startsWith("/launchpad"));

const FEATURES = [
  { href: "/today", label: "Today", icon: CalendarDays },
  { href: "/reception", label: "Reception", icon: ConciergeBell },
  { href: "/properties", label: "Properties", icon: Home },
  { href: "/applicants", label: "Applicants", icon: Users },
  { href: "/viewings", label: "Viewings", icon: Eye },
  { href: "/compliance", label: "Compliance", icon: ShieldCheck },
  { href: "/swarmp", label: ASSISTANT, icon: Sparkles },
  { href: "/linkbot", label: "Linkbot", icon: MessageSquare },
  { href: "/docs", label: "Docs", icon: FileText },
];
const SETUP = [
  { href: "/import", label: "Import", icon: Upload },
  { href: "/integrations", label: "Integrations", icon: Plug },
  { href: "/settings", label: "Settings", icon: Settings, adminOnly: true },
];
const COMPLIANCE = [{ href: "/compliance", label: "Due" }, ...CATEGORIES.map((c) => ({ href: `/compliance/${c.slug}`, label: c.label }))];

/** Wide screens: every feature down the left, with Compliance's pages under it while you're there. */
export function SideNav({ admin }: { admin: boolean }) {
  const pathname = usePathname();
  const line = (l: { href: string; label: string; icon: typeof Home }) => {
    const on = isActive(pathname, l.href);
    return (
      <li key={l.href}>
        <Link href={l.href} aria-current={pathname === l.href ? "page" : undefined} className={cn("flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition", on ? "bg-slate-100 font-medium text-slate-900" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900")}>
          <l.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={on ? 2 : 1.7} />
          {l.label}
        </Link>
        {l.href === "/compliance" && on ? (
          <ul className="my-1 ml-[21px] border-l border-slate-200 pl-3">
            {COMPLIANCE.map((c) => {
              const here = c.href === "/compliance" ? pathname === c.href : isActive(pathname, c.href);
              return <li key={c.href}><Link href={c.href} aria-current={here ? "page" : undefined} className={cn("block rounded-lg px-2.5 py-1.5 text-[13px] transition", here ? "font-medium text-slate-900" : "text-slate-500 hover:text-slate-900")}>{c.label}</Link></li>;
            })}
          </ul>
        ) : null}
      </li>
    );
  };
  return (
    <nav aria-label="Tenurage" className="flex-1 overflow-y-auto px-3 pb-6">
      <ul className="space-y-0.5">{FEATURES.map(line)}</ul>
      <ul className="mt-4 space-y-0.5 border-t border-slate-100 pt-4">{SETUP.filter((l) => admin || !l.adminOnly).map(line)}</ul>
    </nav>
  );
}

const TABS = [
  { href: "/today", label: "Today", icon: CalendarDays },
  { href: "/properties", label: "Properties", icon: Home },
  { href: "/applicants", label: "Applicants", icon: Users },
  { href: "/swarmp", label: ASSISTANT, icon: Sparkles, ai: true },
];

/** Phones and tablets: four tabs along the bottom. */
export function TabBar() {
  const pathname = usePathname();
  return (
    <nav aria-label="Tenurage" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white/85 px-2 pt-2 backdrop-blur-xl lg:hidden" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
      {TABS.map((t) => {
        const on = isActive(pathname, t.href);
        return (
          <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined} className={cn("flex flex-1 flex-col items-center gap-1 py-1 text-[11px]", on ? "font-medium text-slate-900" : "text-slate-500")}>
            <t.icon className={cn("h-[22px] w-[22px]", t.ai && "text-ai-500")} strokeWidth={on ? 2 : 1.7} />
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

const MORE = [
  { href: "/reception", label: "Reception", inSidebar: true },
  { href: "/compliance", label: "Compliance", inSidebar: true },
  { href: "/viewings", label: "Viewings", inSidebar: true },
  { href: "/linkbot", label: "Linkbot", inSidebar: true },
  { href: "/docs", label: "Docs", inSidebar: true },
  { href: "/import", label: "Import", inSidebar: true },
  { href: "/integrations", label: "Integrations", inSidebar: true },
  { href: "/settings", label: "Settings", adminOnly: true, inSidebar: true },
  { href: "/account", label: "Your account" },
];

/** The person's menu: the rest of Tenurage, and sign out. */
export function AccountMenu({ initials, name, agency, admin, signOut }: { initials: string; name: string; agency: string; admin: boolean; signOut: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <details className="group relative" key={pathname}>
      <summary aria-label="Menu" className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white [&::-webkit-details-marker]:hidden">
        {initials}
      </summary>
      <div className="absolute right-0 top-11 z-40 w-60 rounded-2xl border border-slate-200 bg-white p-2 shadow-pop">
        <div className="px-3 py-2">
          <p className="truncate text-sm font-medium text-slate-900">{name}</p>
          <p className="truncate text-xs text-slate-500">{agency}</p>
        </div>
        <ul className="border-t border-slate-100 pt-1">
          {MORE.filter((m) => admin || !m.adminOnly).map((m) => (
            <li key={m.href} className={m.inSidebar ? "lg:hidden" : undefined}>
              <Link href={m.href} className={cn("block rounded-lg px-3 py-2 text-sm hover:bg-slate-50", isActive(pathname, m.href) ? "text-slate-900" : "text-slate-600")}>{m.label}</Link>
            </li>
          ))}
        </ul>
        <div className="mt-1 border-t border-slate-100 pt-1">{signOut}</div>
      </div>
    </details>
  );
}
