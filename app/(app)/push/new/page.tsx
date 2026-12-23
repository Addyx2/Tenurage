import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";

import { Avatar } from "@/components/people";
import { Card, buttonClass, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { rolesOf } from "@/lib/directory/match";
import { directory, searchPeople } from "@/lib/directory/people";
import { displayPhone } from "@/lib/integrations/phone";
import { personByKey, personByPhone } from "@/lib/push/people";
import { TEAMLINE } from "@/lib/reception/triage";

export const metadata = { title: "Text or call someone" };
export const dynamic = "force-dynamic";

const h2 = "text-sm font-semibold text-slate-900";

function Row({ href, first, last, name, detail }: { href?: string; first: string; last: string; name: string; detail: string }) {
  const inside = (
    <>
      <Avatar first={first} last={last} />
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-slate-900">{name}</span><span className="block truncate text-xs text-slate-500">{detail}</span></span>
      {href ? <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" /> : null}
    </>
  );
  return <li>{href ? <Link href={href} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-slate-50">{inside}</Link> : <div className="flex items-center gap-3 px-2 py-2.5 opacity-60">{inside}</div>}</li>;
}

/**
 * Pick who to text or call. Other pages link straight to a person:
 * ?to=user:<id>, ?to=applicant:<id>, ?to=contact:<id>, or ?phone=…&name=…
 */
export default async function NewPushPage({ searchParams }: { searchParams: Promise<{ to?: string; phone?: string; name?: string; q?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const name = String(sp.name ?? "").trim().slice(0, 80);
  let error = "";
  if (sp.to || sp.phone) {
    const person = sp.to ? await personByKey(user.agencyId, String(sp.to)) : await personByPhone(user.agencyId, String(sp.phone), name);
    if (person) redirect(`/push/texts/${person.key}${person.kind === "other" && name ? `?name=${encodeURIComponent(name)}` : ""}`);
    error = sp.to ? "They aren't there any more, or have no phone number." : "That phone number doesn't look right, e.g. 07700 900123.";
  }
  const q = String(sp.q ?? "").trim().slice(0, 80);
  const [team, everyone] = await Promise.all([
    prisma.user.findMany({ where: { agencyId: user.agencyId, deactivatedAt: null, id: { not: user.id } }, orderBy: { firstName: "asc" } }),
    directory(user.agencyId),
  ]);
  const withPhone = searchPeople(everyone, q).filter((p) => p.phone);
  const people = q ? withPhone.slice(0, 20) : [...withPhone].sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime()).slice(0, 8);
  return (
    <div className="space-y-6">
      <h2 className="font-display text-lg font-bold text-slate-900">Who do you want to text or call?</h2>
      {error ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <Card className="min-w-0 p-5">
          <h3 className={h2}>{TEAMLINE}</h3>
          {team.length === 0 ? <p className="mt-2 text-sm text-slate-500">Nobody else is in your team yet.</p> : (
            <ul className="mt-2">{team.map((u) => <Row key={u.id} href={u.mobile ? `/push/texts/user-${u.id}` : undefined} first={u.firstName} last={u.lastName} name={`${u.firstName} ${u.lastName}`} detail={u.mobile ? (u.role === "ADMIN" ? "Admin" : "Negotiator") : "No mobile: an admin adds it in Swarmp Push settings"} />)}</ul>
          )}
        </Card>
        <Card className="min-w-0 p-5">
          <h3 className={h2}>Directory</h3>
          <form className="mt-3 flex gap-2"><input name="q" defaultValue={q} placeholder="Name, number or role" aria-label="Search the Directory" className={inputClass} /><button className={subtleButtonClass}>Search</button></form>
          {people.length === 0 ? <p className="mt-3 text-sm text-slate-500">{q ? `Nobody matching "${q}" has a phone number here.` : "Nobody with a phone number yet."}</p> : (
            <ul className="mt-2">
              {people.map((p) => {
                const name = p.name || displayPhone(p.phone!);
                const [first = "", ...rest] = p.name.split(/\s+/);
                // The record the number is on.
                const to = p.held.find((h) => h.phone)!;
                return <Row key={p.key} href={`/push/new?to=${to.type}:${to.id}`} first={first || "?"} last={rest.at(-1) ?? ""} name={name} detail={`${rolesOf(p)}${p.stopped ? " · texted STOP" : ""}`} />;
              })}
            </ul>
          )}
        </Card>
        <Card className="min-w-0 p-5">
          <h3 className={h2}>Someone else</h3>
          <form className="mt-3 space-y-3">
            <div><label htmlFor="name" className={labelClass}>Name</label><input id="name" name="name" maxLength={80} defaultValue={name} className={`mt-1 ${inputClass}`} /></div>
            <div><label htmlFor="phone" className={labelClass}>Phone</label><input id="phone" name="phone" type="tel" required defaultValue={sp.phone} placeholder="07700 900123" className={`mt-1 ${inputClass}`} /></div>
            <button className={buttonClass}>Next</button>
          </form>
        </Card>
      </div>
    </div>
  );
}
