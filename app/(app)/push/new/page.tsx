import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";

import { Avatar } from "@/components/people";
import { Card, buttonClass, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { partnerTrade } from "@/lib/partners";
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
 * ?to=user:<id>, ?to=applicant:<id>, ?to=partner:<id>, or ?phone=…&name=…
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
  const like = { contains: q, mode: "insensitive" as const };
  const [team, applicants, partners] = await Promise.all([
    prisma.user.findMany({ where: { agencyId: user.agencyId, deactivatedAt: null, id: { not: user.id } }, orderBy: { firstName: "asc" } }),
    prisma.applicant.findMany({ where: { agencyId: user.agencyId, status: { not: "ARCHIVED" }, phone: { not: null }, ...(q ? { OR: [{ firstName: like }, { lastName: like }] } : {}) }, orderBy: { updatedAt: "desc" }, take: q ? 20 : 6 }),
    prisma.partner.findMany({ where: { agencyId: user.agencyId, archivedAt: null, phone: { not: null }, ...(q ? { OR: [{ name: like }, { contact: like }, { trade: like }] } : {}) }, orderBy: { updatedAt: "desc" }, take: q ? 20 : 6 }),
  ]);
  return (
    <div className="space-y-6">
      <h2 className="font-display text-lg font-bold text-slate-900">Who do you want to text or call?</h2>
      {error ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <Card className="p-5">
          <h3 className={h2}>{TEAMLINE}</h3>
          {team.length === 0 ? <p className="mt-2 text-sm text-slate-500">Nobody else is in your team yet.</p> : (
            <ul className="mt-2">{team.map((u) => <Row key={u.id} href={u.mobile ? `/push/texts/user-${u.id}` : undefined} first={u.firstName} last={u.lastName} name={`${u.firstName} ${u.lastName}`} detail={u.mobile ? (u.role === "ADMIN" ? "Admin" : "Negotiator") : "No mobile: an admin adds it in Swarmp Push settings"} />)}</ul>
          )}
        </Card>
        <Card className="p-5">
          <h3 className={h2}>Applicants and partners</h3>
          <form className="mt-3 flex gap-2"><input name="q" defaultValue={q} placeholder="Search by name" aria-label="Search by name" className={inputClass} /><button className={subtleButtonClass}>Search</button></form>
          {applicants.length + partners.length === 0 ? <p className="mt-3 text-sm text-slate-500">{q ? `Nobody called "${q}" has a phone number here.` : "None with a phone number yet."}</p> : (
            <ul className="mt-2">
              {applicants.map((a) => <Row key={a.id} href={`/push/texts/${a.id}`} first={a.firstName} last={a.lastName} name={`${a.firstName} ${a.lastName}`} detail={a.smsOptOutAt ? "Applicant · texted STOP" : "Applicant"} />)}
              {partners.map((p) => <Row key={p.id} href={`/push/new?to=partner:${p.id}`} first={p.name} last="" name={p.name} detail={partnerTrade(p)} />)}
            </ul>
          )}
        </Card>
        <Card className="p-5">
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
