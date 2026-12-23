import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download } from "lucide-react";

import { street } from "@/components/PropertyCard";
import { ContactButtons } from "@/components/people";
import { Badge, buttonClass, inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { REVIEW_MONTHS, rolesOf } from "@/lib/directory/match";
import { heldAbout, personInDirectory, staysFor } from "@/lib/directory/rights";
import { displayPhone } from "@/lib/integrations/phone";
import { KIND_LABEL, type Kind } from "@/lib/reception/triage";

import { eraseAction, setMarketingAction, stillNeededAction } from "../actions";

export const metadata = { title: "Contact" };
export const dynamic = "force-dynamic";

const panel = "rounded-card border border-line bg-white p-5 md:p-7";
const h2 = "text-lg font-semibold tracking-[-0.01em]";
const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric" });

/** One person: every record that holds them, and what they can ask for. */
export default async function DirectoryPersonPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const key = decodeURIComponent((await params).key);
  const { error } = await searchParams;
  const p = await personInDirectory(user.agencyId, key);
  if (!p) notFound();
  const h = await heldAbout(user.agencyId, p);
  const contact = h.contacts[0];
  const name = p.name || (p.phone ? displayPhone(p.phone) : p.email) || "No name yet";
  const to = p.held.find((x) => x.phone);
  const stays = staysFor(p);
  const canErase = stays.length < p.held.length;
  const accepted = h.deals.some((d) => ["ACCEPTED", "COMPLETED"].includes(d.stage));
  const enquiryId = h.enquiries.find((e) => !e.applicantId)?.id;
  const records = p.held.filter((x) => x.type !== "contact");
  const rows: [string, React.ReactNode][] = [
    ["Phone", [...new Set(p.held.map((x) => x.phone).filter((x) => !!x))].map((x) => displayPhone(x!)).join(", ")],
    ["Email", [...new Set(p.held.map((x) => x.email?.toLowerCase()).filter((x) => !!x))].join(", ")],
    ["Came from", contact?.source],
    ["Marketing", p.marketing ? `Agreed ${day.format(p.marketing.at)}: ${p.marketing.how}` : "Hasn't agreed to texts"],
    ["Held since", day.format(new Date(Math.min(...[...h.contacts, ...h.applicants, ...h.landlords, ...h.partners, ...h.tenancies].map((x) => x.createdAt.getTime()))))],
    ["Last contact", day.format(p.lastAt)],
  ];
  return (
    <div className="pt-4 md:pt-8">
      <Link href="/directory" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Directory</Link>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-5 md:mb-8">
        <div className="min-w-0">
          <h1 className="headline break-words text-3xl md:text-[44px]">{name}</h1>
          <p className="mt-1 text-[15px] text-slate-500">{rolesOf(p)}</p>
          {p.stopped ? <div className="mt-3"><Badge tone="slate">Texted STOP</Badge></div> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {to ? <ContactButtons push={`${to.type}:${to.id}`} phone={to.phone} name={name} /> : null}
          {contact ? <Link href={`/directory/contact-${contact.id}/edit`} className={subtleButtonClass}>Edit</Link> : null}
        </div>
      </header>
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {p.due ? (
        <form action={stillNeededAction} className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 lg:mb-6">
          <input type="hidden" name="person" value={p.key} />
          <p>Nobody has been in touch with them for {REVIEW_MONTHS} months. Do you still need their details? If not, erase them below.</p>
          <button className={subtleButtonClass}>Still needed</button>
        </form>
      ) : null}
      <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
        <section className={panel}>
          <h2 className={h2}>Details</h2>
          <dl className="mt-3 text-sm">
            {rows.filter(([, v]) => v).map(([label, v]) => <div key={label} className="flex gap-4 border-t border-slate-100 py-2.5 first:border-t-0"><dt className="w-24 shrink-0 text-slate-500">{label}</dt><dd className="tabular min-w-0 break-words">{v}</dd></div>)}
          </dl>
          <form action={setMarketingAction} className="border-t border-slate-100 pt-4 text-sm">
            <input type="hidden" name="person" value={p.key} />
            {p.marketing ? <button name="agreed" value="no" className={subtleButtonClass}>They don&apos;t want marketing now</button> : (
              <details>
                <summary className="cursor-pointer text-slate-600 hover:text-slate-900">Record that they agreed to marketing texts</summary>
                <div className="mt-3 flex flex-wrap gap-2"><input name="how" required maxLength={200} aria-label="How they agreed" placeholder="How they agreed, e.g. ticked the box on our form" className={`${inputClass} min-w-0 flex-1`} /><button name="agreed" value="yes" className={subtleButtonClass}>Save</button></div>
              </details>
            )}
          </form>
          {contact?.notes ? <p className="mt-3 whitespace-pre-wrap border-t border-slate-100 pt-4 text-[15px] leading-relaxed text-slate-700">{contact.notes}</p> : null}
          {p.sharedWith.length ? <p className="mt-3 border-t border-slate-100 pt-4 text-sm text-slate-500">{p.sharedWith.join(" and ")} {p.sharedWith.length === 1 ? "has" : "have"} the same number or email.</p> : null}
        </section>
        <section className={panel}>
          <h2 className={h2}>In Tenurage</h2>
          <ul className="mt-2 text-sm">
            {records.map((x) => <li key={x.id} className="border-t border-slate-100 first:border-t-0"><Link href={x.href} className="group flex items-center justify-between gap-3 py-3"><span className="font-medium group-hover:underline">{x.role}</span><span className="text-slate-500">{x.name}</span></Link></li>)}
            {h.enquiries.slice(0, 10).map((e) => <li key={e.id} className="border-t border-slate-100 first:border-t-0"><Link href={`/reception/${e.id}`} className="group flex items-start justify-between gap-3 py-3"><span className="min-w-0"><span className="font-medium group-hover:underline">Enquiry: {(KIND_LABEL[e.kind as Kind] ?? "General").toLowerCase()}</span><span className="block truncate text-slate-500">{e.property ? street(e.property.address) : e.message}</span></span><span className="tabular shrink-0 text-slate-500">{day.format(e.createdAt)}</span></Link></li>)}
          </ul>
          {!records.length && !h.enquiries.length ? <p className="mt-3 text-sm text-slate-500">Nothing yet.</p> : null}
          {h.enquiries.length > 10 ? <p className="mt-2 text-sm text-slate-500">And {h.enquiries.length - 10} older enquiries.</p> : null}
          {contact && !h.applicants.length ? <Link href={enquiryId ? `/applicants/new?enquiry=${enquiryId}` : `/applicants/new?contact=${contact.id}`} className={`${buttonClass} mt-4`}>Make them an applicant</Link> : null}
        </section>
        <section className={`${panel} lg:col-span-2`}>
          <h2 className={h2}>If they ask about their details</h2>
          <div className="mt-4 grid gap-6 text-sm md:grid-cols-2">
            <div>
              <h3 className="font-medium">A copy of what you hold</h3>
              <p className="mt-1 text-slate-600">You usually have a month to send it. Check who&apos;s asking, and take out anything about someone else first. It doesn&apos;t include rent payments, notices, files, documents, or chats that mention them.</p>
              <a href={`/directory/${p.key}/download`} download className={`${subtleButtonClass} mt-3`}><Download className="h-4 w-4" /> Download a copy</a>
            </div>
            <div>
              <h3 className="font-medium">Erase their details</h3>
              {canErase ? (
                <details className="mt-1">
                  <summary className="cursor-pointer text-slate-600 hover:text-slate-900">Erase {name}</summary>
                  <p className="mt-2 text-slate-600">
                    {stays.length ? `This removes them ${h.applicants.length ? "as an applicant" : "as an enquirer"}, with what's on that record. They stay as ${stays.map((x) => x.role.toLowerCase()).join(" and ")}, because you need those records.` : p.sharedWith.length ? "This removes their record and what's linked to it. Texts and calls known only by the number stay, because someone else has the same one." : "This removes them, with their enquiries, texts and calls, for good."}
                    {accepted ? " An accepted offer stays on record." : ""}{p.stopped ? " Their STOP is kept against the number, so they're never texted by mistake." : ""}{h.applicants.some((a) => a.reapitId) ? " Delete them in Reapit first, or the next sync brings them back." : ""} Files, documents and chats that mention them aren&apos;t touched.
                  </p>
                  <form action={eraseAction} className="mt-3 flex flex-wrap items-center gap-3">
                    <input type="hidden" name="person" value={p.key} />
                    <label className="flex items-center gap-2"><input type="checkbox" required /> I understand this can&apos;t be undone</label>
                    <button className={`${subtleButtonClass} text-red-700 hover:border-red-300`}>Erase for good</button>
                  </form>
                </details>
              ) : <p className="mt-1 text-slate-600">They&apos;re held as {stays.map((x) => x.role.toLowerCase()).join(" and ")}. Those records stay while you need them for the law or your accounts.</p>}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
