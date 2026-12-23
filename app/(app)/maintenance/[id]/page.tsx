import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { ContactButtons } from "@/components/people";
import { Badge, buttonClass, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayLabel, STATE_TONE } from "@/lib/compliance";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { STAGES, stageOf, targetStatus, urgencyOf } from "@/lib/maintenance/rules";
import { partnerTrade } from "@/lib/partners";
import { poundsLabel } from "@/lib/pounds";
import { TEAMLINE } from "@/lib/reception/triage";
import { londonDay } from "@/lib/time";

import { addNoteAction, arrangeAction, closeRepairAction, reopenRepairAction } from "../actions";
import { RepairForm } from "../RepairForm";

export const metadata = { title: "Repair" };
export const dynamic = "force-dynamic";

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });
const panel = "rounded-card border border-line bg-white p-5 md:p-7";
const h2 = "text-lg font-semibold tracking-[-0.01em]";

export default async function RepairPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { error } = await searchParams;
  const r = await prisma.repair.findFirst({ where: { id, agencyId: user.agencyId }, include: { property: true, partner: true, assignee: true, asset: { include: { repairs: { where: { id: { not: id } }, select: { costPence: true } } } }, notes: { orderBy: { createdAt: "desc" } } } });
  if (!r) notFound();
  const [partners, team, properties] = await Promise.all([
    prisma.partner.findMany({ where: { agencyId: user.agencyId, OR: [{ archivedAt: null, kind: { in: ["contractor", "other"] } }, { id: r.partnerId ?? "" }] }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ where: { agencyId: user.agencyId, OR: [{ deactivatedAt: null }, { id: r.assigneeId ?? "" }] }, orderBy: { firstName: "asc" }, select: { id: true, firstName: true, lastName: true } }),
    prisma.property.findMany({ where: { agencyId: user.agencyId }, select: { id: true, address: true }, orderBy: { address: "asc" } }),
  ]);
  const open = r.status === "OPEN";
  const urgency = urgencyOf(r.urgency);
  const target = targetStatus(r);
  const stage = stageOf(r);
  const thing = r.asset;
  const guarantee = thing && day(thing.warrantyUntil);
  const before = thing?.repairs.reduce((t, x) => t + (x.costPence ?? 0), 0) ?? 0;

  return (
    <div className="pt-4 md:pt-8">
      <Link href="/maintenance" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Maintenance</Link>
      <header className="mb-6 md:mb-8">
        <h1 className="headline break-words text-3xl md:text-[44px]">{r.title}</h1>
        <p className="mt-2 text-[15px] text-slate-500"><Link href={`/properties/${r.propertyId}`} className="hover:text-slate-900 hover:underline">{r.property.address}</Link></p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Badge tone={open ? (stage === "ARRANGE" || stage === "CHECK" ? "amber" : "blue") : stage === "DONE" ? "green" : "slate"}>{STAGES[stage]}</Badge>
          <Badge tone={urgency.tone}>{urgency.label}</Badge>
          {open ? <Badge tone={target.state === "ok" ? "neutral" : STATE_TONE[target.state]} className="tabular">{target.label}</Badge> : null}
          {r.costPence !== null ? <Badge tone="slate" className="tabular">Cost {poundsLabel(r.costPence)}</Badge> : null}
        </div>
      </header>
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}

      <div className="grid items-start gap-4 lg:grid-cols-3 lg:gap-6">
        <div className="space-y-4 lg:col-span-2 lg:space-y-6">
          {open ? (
            <section className={panel}>
              <h2 className={h2}>Who&apos;s fixing it</h2>
              <form action={arrangeAction} key={r.updatedAt.toISOString()} className="mt-4 grid gap-4 sm:grid-cols-2">
                <input type="hidden" name="repairId" value={r.id} />
                <div><label className={labelClass} htmlFor="partnerId">Contractor</label><select id="partnerId" name="partnerId" defaultValue={r.partnerId ?? ""} className={`mt-1 ${inputClass}`}><option value="">Nobody yet</option>{partners.map((p) => <option key={p.id} value={p.id}>{p.name} ({partnerTrade(p)})</option>)}</select>{partners.length === 0 ? <p className="mt-1 text-xs text-slate-500">Add your contractors under <Link href="/partners" className="underline">Partners</Link>.</p> : null}</div>
                <div><label className={labelClass} htmlFor="assigneeId">Looked after by</label><select id="assigneeId" name="assigneeId" defaultValue={r.assigneeId ?? ""} className={`mt-1 ${inputClass}`}><option value="">Nobody in {TEAMLINE}</option>{team.map((u) => <option key={u.id} value={u.id}>{u.firstName} {u.lastName}{u.id === user.id ? " (you)" : ""}</option>)}</select></div>
                <div><label className={labelClass} htmlFor="date">Visit on</label><input id="date" name="date" type="date" defaultValue={r.visitAt ? londonDay(r.visitAt) : ""} className={`mt-1 ${inputClass}`} /></div>
                <div><label className={labelClass} htmlFor="time">At</label><input id="time" name="time" type="time" defaultValue={r.visitAt ? hm.format(r.visitAt) : ""} className={`mt-1 ${inputClass}`} /><p className="mt-1 text-xs text-slate-500">Left blank, it&apos;s 9am.</p></div>
                <div className="sm:col-span-2"><button className={buttonClass}>Save</button></div>
              </form>
              {r.partner?.phone ? <div className="mt-5 border-t border-slate-200 pt-5"><p className="mb-2 text-sm text-slate-500">{[r.partner.contact || r.partner.name, displayPhone(r.partner.phone)].join(" · ")}</p><ContactButtons push={`partner:${r.partner.id}`} phone={r.partner.phone} name={r.partner.name} /></div> : null}
            </section>
          ) : null}

          <section className={panel}>
            <h2 className={h2}>History</h2>
            <form action={addNoteAction} key={r.notes.length} className="mt-3 flex gap-2">
              <input type="hidden" name="repairId" value={r.id} />
              <input name="body" required maxLength={2000} aria-label="Add a note" placeholder="Add a note" className={inputClass} />
              <button className={subtleButtonClass}>Add</button>
            </form>
            <ul className="mt-3">
              {r.notes.map((n) => (
                <li key={n.id} className="border-t border-slate-200 py-3 first:border-t-0">
                  <p className="whitespace-pre-line break-words text-[15px]">{n.body}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{n.byName}, {when.format(n.createdAt)}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="space-y-4 lg:space-y-6">
          {thing ? (
            <section id="asset" className={panel}>
              <h2 className={h2}><Link href={`/properties/${r.propertyId}/assets/${thing.id}`} className="hover:underline">{thing.name}</Link></h2>
              <p className="mt-1 text-sm text-slate-500">{[[thing.brand, thing.model].filter(Boolean).join(" "), thing.serial && `serial ${thing.serial}`, thing.room].filter(Boolean).join(", ") || "No make or model recorded"}</p>
              {guarantee && guarantee >= londonDay() ? <p className="tabular mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Under guarantee until {dayLabel(guarantee)}. Try whoever gave it before paying for the repair.</p> : null}
              {thing.recallOpen ? <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">It may be recalled. <Link href={`/properties/${r.propertyId}/assets/${thing.id}#recalls`} className="underline">Check the notice</Link></p> : null}
              {thing.details ? <p className="mt-3 whitespace-pre-line break-words text-sm">{thing.details}</p> : null}
              {thing.repairs.length || thing.pricePence !== null ? <p className="tabular mt-3 text-sm text-slate-500">{[thing.repairs.length ? `${thing.repairs.length} other repair${thing.repairs.length === 1 ? "" : "s"}${before ? `, ${poundsLabel(before)}` : ""}.` : "", thing.pricePence !== null ? `A new one costs ${poundsLabel(thing.pricePence)}.` : ""].filter(Boolean).join(" ")}</p> : null}
            </section>
          ) : null}
          <section className={panel}>
            <h2 className={h2}>The problem</h2>
            {r.details ? <p className="mt-3 whitespace-pre-line break-words text-[15px]">{r.details}</p> : null}
            <p className="mt-3 text-sm text-slate-500">Reported {when.format(r.createdAt)}{r.reporterName ? ` by ${r.reporterName}` : ""}</p>
            {r.reporterPhone ? <div className="mt-3"><p className="mb-2 text-sm">{displayPhone(r.reporterPhone)}</p><ContactButtons push={`phone:${r.reporterPhone}`} phone={r.reporterPhone} name={r.reporterName || "them"} /></div> : null}
            {r.reporterEmail ? <p className="mt-2 break-words text-sm"><a href={`mailto:${r.reporterEmail}`} className="hover:underline">{r.reporterEmail}</a></p> : null}
            {r.enquiryId ? <p className="mt-3 text-sm"><Link href={`/reception/${r.enquiryId}`} className="font-medium underline">The enquiry in Reception</Link></p> : null}
          </section>
          <section className={panel}>
            {open ? (
              <>
                <h2 className={h2}>Finish it</h2>
                <form action={closeRepairAction} className="mt-3 space-y-3">
                  <input type="hidden" name="repairId" value={r.id} />
                  <div><label className={labelClass} htmlFor="cost">Cost (optional)</label><input id="cost" name="cost" inputMode="decimal" placeholder="£85.50" className={`mt-1 ${inputClass}`} /></div>
                  <div><label className={labelClass} htmlFor="body">What was done</label><textarea id="body" name="body" rows={2} maxLength={1900} className={`mt-1 ${inputClass}`} /></div>
                  <div className="flex flex-wrap gap-2"><button name="outcome" value="DONE" className={buttonClass}>It&apos;s fixed</button><button name="outcome" value="CANCELLED" className={subtleButtonClass}>Not needed</button></div>
                </form>
              </>
            ) : (
              <form action={reopenRepairAction}><input type="hidden" name="repairId" value={r.id} /><button className={`${subtleButtonClass} w-full`}>Open it again</button></form>
            )}
          </section>
        </div>
      </div>

      <details className="mt-6 text-sm">
        <summary className="w-fit cursor-pointer text-slate-500 hover:text-slate-900">Change the details</summary>
        <div className={`${panel} mt-3 max-w-2xl`}>
          <RepairForm properties={properties} repairId={r.id} initial={{ propertyId: r.propertyId, assetId: r.assetId ?? "", title: r.title, details: r.details, urgency: r.urgency, reporterName: r.reporterName, reporterPhone: r.reporterPhone ? displayPhone(r.reporterPhone) : "", reporterEmail: r.reporterEmail ?? "" }} />
        </div>
      </details>
    </div>
  );
}
