"use client";

import { ASSISTANT } from "@/lib/assistant";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { BookUser, Box, CalendarDays, ChevronDown, ConciergeBell, FileText, Handshake, Home, KeyRound, Megaphone, Plug, PoundSterling, Scale, Settings, ShieldCheck, Sparkles, Sun, Upload, UsersRound, Wallet, Wrench } from "lucide-react";

import { useSwarmpPanel } from "@/components/swarmp/Copilot";
import { CATEGORIES } from "@/lib/compliance";
import { NAV_COOKIE, writeClosed, type SectionId } from "@/lib/nav";
import { TEAMLINE } from "@/lib/reception/triage";
import { cn } from "@/lib/utils";

interface NavLink {
  href: string;
  label: string;
  icon: typeof Home;
  adminOnly?: boolean;
  /** Other addresses that belong to it. */
  also?: string[];
  /** Its own pages, listed under it while you're there. The first is its main screen. */
  pages?: { href: string; label: string }[];
  /** Its pages are features of their own, so they're always listed, on phones too. */
  open?: boolean;
}

const LEGALS_PAGES = [
  { href: "/legals", label: "Due" },
  { href: "/legals/landlords", label: "Landlords" },
  { href: "/legals/ownerships", label: "Ownerships" },
  { href: "/legals/agreements", label: "Agreements" },
  { href: "/legals/notices", label: "Notices" },
  { href: "/legals/other", label: "Other" },
];

const DISPOSITION_PAGES = [
  { href: "/disposition", label: "Offers" },
  { href: "/disposition/sales", label: "Sales" },
  { href: "/disposition/lettings", label: "Lettings" },
];

/** Everything in Tenurage, in the order the sidebar and the phone menu show it. */
const NAV: { id?: SectionId; title?: string; links: NavLink[] }[] = [
  {
    links: [
      { href: "/today", label: "Today", icon: Sun, also: ["/launchpad"] },
      { href: "/swarmp", label: ASSISTANT, icon: Sparkles, also: ["/push", "/skills"], open: true, pages: [{ href: "/swarmp", label: "Chat" }, { href: "/push", label: "Swarmp Push" }, { href: "/skills", label: "Skills" }] },
    ],
  },
  {
    id: "cornerstone",
    title: "Cornerstone",
    links: [
      { href: "/properties", label: "Properties", icon: Home, also: ["/assets"], open: true, pages: [{ href: "/properties", label: "All properties" }, { href: "/assets", label: "Assets" }] },
      { href: "/listings", label: "Listings", icon: Megaphone, also: ["/applicants"], open: true, pages: [{ href: "/listings", label: "All listings" }, { href: "/applicants", label: "Applicants" }] },
      { href: "/teamline/inbox", label: TEAMLINE, icon: UsersRound, also: ["/teamline"] },
      { href: "/partners", label: "Partners", icon: Handshake },
      { href: "/directory", label: "Directory", icon: BookUser },
      { href: "/calendar", label: "Calendar", icon: CalendarDays },
      { href: "/disposition", label: "Disposition", icon: KeyRound, pages: DISPOSITION_PAGES },
      { href: "/docs", label: "Docs", icon: FileText },
    ],
  },
  {
    id: "operations",
    title: "Operations",
    links: [
      { href: "/reception", label: "Reception", icon: ConciergeBell },
      { href: "/maintenance", label: "Maintenance", icon: Wrench },
      { href: "/compliance", label: "Compliance", icon: ShieldCheck, pages: [{ href: "/compliance", label: "Due" }, ...CATEGORIES.map((c) => ({ href: `/compliance/${c.slug}`, label: c.label }))] },
      { href: "/legals", label: "Legals", icon: Scale, pages: LEGALS_PAGES },
      { href: "/payments", label: "Payments", icon: PoundSterling, pages: [{ href: "/payments", label: "Rent" }, { href: "/payments/match", label: "To match" }, { href: "/payments/landlords", label: "Landlords" }, { href: "/payments/banks", label: "Bank accounts" }] },
      { href: "/walkthroughs", label: "Walkthroughs", icon: Box },
    ],
  },
  {
    id: "admin",
    title: "Admin",
    links: [
      { href: "/import", label: "Import", icon: Upload },
      { href: "/integrations", label: "Integrations", icon: Plug },
      { href: "/accounts/billing", label: "Accounts", icon: Wallet, adminOnly: true, also: ["/accounts"], pages: [{ href: "/accounts/billing", label: "Billing" }] },
      { href: "/settings", label: "Settings", icon: Settings, adminOnly: true },
    ],
  },
];

const under = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);
const isActive = (pathname: string, l: Pick<NavLink, "href" | "also">) => [l.href, ...(l.also ?? [])].some((h) => under(pathname, h));
const groupsFor = (admin: boolean) => NAV.map((g) => ({ ...g, links: g.links.filter((l) => admin || !l.adminOnly) }));

/** How many things wait behind each link, by its address. */
type Waiting = Record<string, number>;
const Count = ({ n }: { n: number | undefined }) => (n ? <span className="tabular ml-auto rounded-full bg-slate-900 px-1.5 text-[11px] font-semibold leading-[18px] text-white">{n > 99 ? "99+" : n}<span className="sr-only"> waiting</span></span> : null);

/**
 * Down the left: icons on tablets, and everything by name on wide screens, in
 * sections that fold away. A folded section still shows the page you're on and
 * how much is waiting in it. `closed` is what this person folded last time.
 */
export function SideNav({ admin, waiting, closed: before }: { admin: boolean; waiting: Waiting; closed: SectionId[] }) {
  const pathname = usePathname();
  const [closed, setClosed] = useState(before);
  const fold = (id: SectionId) => {
    const next = closed.includes(id) ? closed.filter((c) => c !== id) : [...closed, id];
    setClosed(next);
    document.cookie = `${NAV_COOKIE}=${writeClosed(next)}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <nav aria-label="Tenurage" className="flex-1 overflow-y-auto px-2 pb-6 lg:px-3">
      {groupsFor(admin).map((g, i) => {
        const folded = !!g.id && closed.includes(g.id);
        const hidden = folded ? g.links.reduce((n, l) => n + (isActive(pathname, l) ? 0 : waiting[l.href] ?? 0), 0) : 0;
        return (
          <div key={g.links[0]!.href} className={cn(i > 0 && "mt-3 border-t border-slate-100 pt-3")}>
            {g.id ? (
              <h2 className="hidden lg:block">
                <button type="button" onClick={() => fold(g.id!)} aria-expanded={!folded} aria-controls={`nav-${g.id}`} className="mb-0.5 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-50 hover:text-slate-900">
                  {g.title}
                  <Count n={hidden} />
                  <ChevronDown className={cn("h-3.5 w-3.5 transition-transform motion-reduce:transition-none", !hidden && "ml-auto", folded && "-rotate-90")} aria-hidden="true" />
                </button>
              </h2>
            ) : null}
            <ul id={g.id ? `nav-${g.id}` : undefined} aria-label={g.title} className="space-y-0.5">
              {g.links.map((l) => {
                const on = isActive(pathname, l);
                // Under a feature that's always listed, only what its own link doesn't already open.
                const pages = l.open ? l.pages?.slice(1) : on ? l.pages : undefined;
                return (
                  <li key={l.href} className={cn(folded && !on && "lg:hidden")}>
                    <Link href={l.href} title={l.label} aria-current={pathname === l.href ? "page" : undefined} className={cn("relative flex items-center justify-center gap-3 rounded-xl py-2.5 text-sm transition lg:justify-start lg:px-3 lg:py-2", on ? "bg-slate-100 font-medium text-slate-900" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900")}>
                      <l.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={on ? 2 : 1.7} aria-hidden="true" />
                      <span className="max-lg:sr-only">{l.label}</span>
                      <span className="ml-auto hidden lg:block"><Count n={waiting[l.href]} /></span>
                      {waiting[l.href] ? <span className="absolute right-2 top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-red-500 lg:hidden"><span className="sr-only">{waiting[l.href]} waiting</span></span> : null}
                    </Link>
                    {pages?.length ? (
                      <ul className="my-1 ml-[21px] hidden border-l border-slate-200 pl-3 lg:block">
                        {pages.map((p) => {
                          const here = p.href === l.href ? pathname === p.href : under(pathname, p.href);
                          return <li key={p.href}><Link href={p.href} aria-current={here ? "page" : undefined} className={cn("block rounded-lg px-2.5 py-1.5 text-[13px] transition", here ? "font-medium text-slate-900" : "text-slate-500 hover:text-slate-900")}>{p.label}</Link></li>;
                        })}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

const TABS = [
  { href: "/today", label: "Today", icon: Sun, also: ["/launchpad"] },
  { href: "/properties", label: "Properties", icon: Home, also: ["/assets"] },
  { href: "/listings", label: "Listings", icon: Megaphone, also: ["/applicants"] },
  { href: "/swarmp", label: ASSISTANT, icon: Sparkles, ai: true },
];

/** Phones: four tabs along the bottom. Swarmp's opens it over the page you're on, so it knows what you're looking at. */
export function TabBar() {
  const pathname = usePathname();
  const swarmp = useSwarmpPanel();
  return (
    <nav aria-label="Tenurage" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white/85 px-2 pt-2 backdrop-blur-xl md:hidden" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
      {TABS.map((t) => {
        const on = isActive(pathname, t);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            onClick={t.ai && !on ? (e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey) return;
              e.preventDefault();
              swarmp.show();
            } : undefined}
            className={cn("relative flex flex-1 flex-col items-center gap-1 py-1 text-[11px]", on ? "font-medium text-slate-900" : "text-slate-500")}
          >
            <t.icon className={cn("h-[22px] w-[22px]", t.ai && "text-ai-500", t.ai && swarmp.live && "animate-pulse motion-reduce:animate-none")} strokeWidth={on ? 2 : 1.7} aria-hidden="true" />
            {t.label}
            {t.ai && swarmp.waiting && !on ? <span className="absolute left-1/2 top-0.5 ml-2 h-2.5 w-2.5 rounded-full bg-ai-500"><span className="sr-only">Something is waiting for you</span></span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** The person's menu: their account and sign out, and on phones the rest of Tenurage. */
export function AccountMenu({ initials, name, agency, admin, waiting, signOut }: { initials: string; name: string; agency: string; admin: boolean; waiting: Waiting; signOut: React.ReactNode }) {
  const pathname = usePathname();
  const any = Object.values(waiting).some(Boolean);
  const item = (l: { href: string; label: string; also?: string[] }) => <Link href={l.href} className={cn("flex items-center rounded-lg px-3 py-2 text-sm hover:bg-slate-50", isActive(pathname, l) ? "font-medium text-slate-900" : "text-slate-600")}>{l.label}<Count n={waiting[l.href]} /></Link>;
  return (
    <details className="group relative" key={pathname}>
      <summary aria-label={any ? "Menu, something is waiting" : "Menu"} className="relative flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white [&::-webkit-details-marker]:hidden">
        {initials}
        {any ? <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-white bg-red-500 lg:hidden" /> : null}
      </summary>
      <div className="absolute right-0 top-11 z-40 max-h-[calc(100dvh-9rem)] w-60 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-pop">
        <div className="px-3 py-2">
          <p className="truncate text-sm font-medium text-slate-900">{name}</p>
          <p className="truncate text-xs text-slate-500">{agency}</p>
        </div>
        <div className="lg:hidden">
          {groupsFor(admin).map((g) => ({ ...g, links: g.links.filter((l) => l.open || !TABS.some((t) => t.href === l.href)) })).filter((g) => g.links.length).map((g) => (
            <div key={g.links[0]!.href} className="mt-1 border-t border-slate-100 pt-1">
              {g.title ? <p className="px-3 pb-0.5 pt-2 text-xs font-medium text-slate-500">{g.title}</p> : null}
              <ul aria-label={g.title}>{g.links.map((l) => (
                <li key={l.href}>
                  {item(l)}
                  {l.open ? <ul className="ml-3 border-l border-slate-200 pl-1">{l.pages?.slice(1).map((p) => <li key={p.href}>{item(p)}</li>)}</ul> : null}
                </li>
              ))}</ul>
            </div>
          ))}
        </div>
        <div className="mt-1 border-t border-slate-100 pt-1">{item({ href: "/account", label: "Your account" })}</div>
        {signOut}
      </div>
    </details>
  );
}
