import Link from "next/link";
import { BookUser, Plus } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { Avatar, ContactButtons } from "@/components/people";
import { Badge, EmptyState, buttonClass, inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { GROUPS, REVIEW_MONTHS, rolesOf, type Group } from "@/lib/directory/match";
import { directory, searchPeople } from "@/lib/directory/people";
import { displayPhone } from "@/lib/integrations/phone";
import { cn } from "@/lib/utils";

export const metadata = { title: "Directory" };
export const dynamic = "force-dynamic";

const PER_PAGE = 50;

/** Everyone outside Teamline whose details the agency holds. */
export default async function DirectoryPage({ searchParams }: { searchParams: Promise<{ show?: string; q?: string; page?: string; erased?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const show = sp.show === "check" ? "check" : Object.hasOwn(GROUPS, sp.show ?? "") ? (sp.show as Group) : null;
  const q = (sp.q ?? "").trim().slice(0, 80);
  const all = await directory(user.agencyId);
  const inGroup = (g: Group | "check" | null) => all.filter((p) => !g || (g === "check" ? p.due : p.held.some((h) => h.group === g)));
  const found = searchPeople(inGroup(show), q);
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const people = found.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const href = (g: string | null, n = 1) => {
    const s = new URLSearchParams({ ...(g ? { show: g } : {}), ...(q ? { q } : {}), ...(n > 1 ? { page: String(n) } : {}) }).toString();
    return s ? `/directory?${s}` : "/directory";
  };
  const chips = [[null, "Everyone"], ...Object.entries(GROUPS), ["check", "To check"]].map(([g, label]) => ({ g: g as Group | "check" | null, label: label!, n: inGroup(g as Group | "check" | null).length })).filter((c) => !c.g || c.n || c.g === show);

  return (
    <>
      <PageTitle
        title="Directory."
        subtitle={all.length ? `${all.length} ${all.length === 1 ? "person" : "people"}.` : undefined}
        description="Everyone the agency holds details for, once each. Reception adds whoever gets in touch, and Swarmp Push finds them here."
        actions={<Link href="/directory/new" className={buttonClass}><Plus className="h-4 w-4" /> Add someone</Link>}
      />
      {sp.erased ? <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Erased, with their enquiries, texts and calls.</p> : null}
      {all.length === 0 ? <EmptyState icon={BookUser} title="Nobody yet" description="People are added as they get in touch." action={<Link href="/directory/new" className={buttonClass}>Add someone</Link>} /> : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-1.5">
            {chips.map((c) => <Link key={c.label} href={href(c.g)} aria-current={c.g === show ? "page" : undefined} className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm", c.g === show ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600 hover:text-slate-900")}>{c.label} <span className="tabular opacity-60">{c.n}</span></Link>)}
            <form action="/directory" role="search" className="w-full sm:ml-auto sm:w-64">
              {show ? <input type="hidden" name="show" value={show} /> : null}
              <input type="search" name="q" defaultValue={q} aria-label="Search the Directory" placeholder="Name, number or email" className={`${inputClass} py-2`} />
            </form>
          </div>
          {show === "check" ? <p className="mb-4 text-sm text-slate-500">Nobody has been in touch with them for {REVIEW_MONTHS} months. Open each one to keep it or erase it. Nothing is erased by itself.</p> : null}
          {show === "looking" ? <p className="mb-4 text-sm text-slate-500">They&apos;re looking, but aren&apos;t on a listing. Open one to choose a listing for them. Swarmp Push texts them homes that match if they&apos;ve agreed to marketing texts.</p> : null}
          {people.length === 0 ? <EmptyState icon={BookUser} title="Nobody matches" action={<Link href="/directory" className={subtleButtonClass}>Show everyone</Link>} /> : (
            <ul className="overflow-hidden rounded-card border border-line bg-white">
              {people.map((p) => {
                const name = p.name || (p.phone ? displayPhone(p.phone) : p.email) || "No name";
                const [first = "", ...rest] = p.name.split(/\s+/);
                const to = p.held.find((h) => h.phone);
                return (
                  <li key={p.key} className="relative flex items-center gap-3 border-t border-slate-100 px-4 py-3 first:border-t-0 hover:bg-slate-50 md:px-5">
                    <Avatar first={first || "?"} last={rest.at(-1) ?? ""} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Link href={`/directory/${p.key}`} className="truncate text-[15px] font-medium after:absolute after:inset-0">{name}</Link>
                        {p.stopped ? <Badge tone="slate" className="hidden sm:inline-flex">Texted STOP</Badge> : null}
                        {p.due && show !== "check" ? <Badge tone="amber" className="hidden sm:inline-flex">To check</Badge> : null}
                      </div>
                      <p className="truncate text-sm text-slate-500">{rolesOf(p)}</p>
                    </div>
                    <p className="tabular hidden w-56 min-w-0 text-sm text-slate-500 lg:block"><span className="block truncate">{p.phone && p.name ? displayPhone(p.phone) : ""}</span><span className="block truncate">{p.name || p.phone ? p.email : ""}</span></p>
                    {to ? <ContactButtons compact className="relative z-10" push={`${to.type}:${to.id}`} phone={to.phone} name={name} /> : <span className="hidden w-[120px] shrink-0 lg:block" />}
                  </li>
                );
              })}
            </ul>
          )}
          {pages > 1 ? (
            <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
              {page > 1 ? <Link href={href(show, page - 1)} className={subtleButtonClass}>Back</Link> : <span />}
              <span className="tabular text-slate-500">Page {page} of {pages}</span>
              {page < pages ? <Link href={href(show, page + 1)} className={subtleButtonClass}>Next</Link> : <span />}
            </nav>
          ) : null}
        </>
      )}
    </>
  );
}
