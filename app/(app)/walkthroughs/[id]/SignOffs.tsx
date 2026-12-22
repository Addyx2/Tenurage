import { Badge, buttonClass, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { dayLabel } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { londonDay } from "@/lib/time";
import { absoluteUrl } from "@/lib/url";
import { eachTenant } from "@/lib/walkthroughs/rules";
import { holds, signPath, type Note } from "@/lib/walkthroughs/sign";

import { askToSignAction, stopSigningAction, textToSignAction } from "../actions";

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** The tenants who have been asked to agree a move-in check, and what they said. */
export async function SignOffs({ agencyId, walkthrough: w }: { agencyId: string; walkthrough: { id: string; propertyId: string; status: string; seal: string | null } }) {
  if (w.status !== "LOCKED") return <p className="mt-1 text-sm text-slate-500">Lock it first. Then each tenant gets a link to look round, say what isn&apos;t right, and sign.</p>;
  const [all, tenancies] = await Promise.all([
    prisma.walkthroughSignOff.findMany({ where: { walkthroughId: w.id, agencyId }, orderBy: { createdAt: "asc" } }),
    prisma.tenancy.findMany({ where: { agencyId, propertyId: w.propertyId }, orderBy: { startOn: "desc" }, take: 5 }),
  ]);
  const links = await Promise.all(all.map((s) => (s.token ? absoluteUrl(signPath(s.token)) : null)));
  const left = tenancies.filter((t) => eachTenant(t.tenants).some((n) => !all.some((s) => s.name.toLowerCase() === n.toLowerCase())));
  return (
    <>
      <p className="mt-1 text-sm text-slate-500">Each tenant looks round it, says what isn&apos;t right, and signs. It&apos;s kept with their tenancy, under Agreements.</p>
      <ul className="mt-2">
        {all.map((s, i) => {
          const notes = s.notes as unknown as Note[];
          return (
            <li key={s.id} className="border-t border-slate-200 py-3 text-sm first:border-t-0">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="break-words font-medium">{s.name}</span>{s.signedAt ? <Badge tone="green">Signed</Badge> : <Badge tone="amber">Not signed</Badge>}</div>
              {s.signedAt ? (
                <>
                  <p className="text-slate-500">As {s.signedName}, {when.format(s.signedAt)}</p>
                  {!holds(s, w.seal) ? <p role="alert" className="mt-1 text-red-700">This signature doesn&apos;t match the record any more.</p> : null}
                  {notes.length ? <ul className="mt-2 space-y-1.5 rounded-xl bg-amber-50 px-3 py-2.5 text-amber-900">{notes.map((n, k) => <li key={k} className="whitespace-pre-line break-words">{n.room ? <strong className="font-medium">{n.room}: </strong> : null}{n.text}</li>)}</ul> : <p className="text-slate-500">Raised nothing.</p>}
                  {links[i] ? <div className="mt-1.5 flex flex-wrap items-center gap-4 text-xs text-slate-500"><a href={links[i]} target="_blank" rel="noreferrer" className="underline hover:text-slate-900">Their copy</a><form action={stopSigningAction}><input type="hidden" name="walkthroughId" value={w.id} /><input type="hidden" name="signOffId" value={s.id} /><button className="hover:text-red-600">Turn off their link</button></form></div> : null}
                </>
              ) : (
                <>
                  <p className="text-slate-500">{s.textedAt ? `Texted to ${displayPhone(s.phone!)}, ${when.format(s.textedAt)}` : "Link not texted yet"}{s.openedAt ? `. Opened ${when.format(s.openedAt)}` : ""}</p>
                  <input readOnly aria-label={`${s.name}'s link`} value={links[i] ?? ""} className={`mt-2 ${inputClass}`} />
                  <form action={textToSignAction} className="mt-2 flex gap-2"><input type="hidden" name="walkthroughId" value={w.id} /><input type="hidden" name="signOffId" value={s.id} /><input name="phone" type="tel" required aria-label={`${s.name}'s mobile`} placeholder="Mobile number" defaultValue={s.phone ? displayPhone(s.phone) : ""} className={`${inputClass} min-w-0 flex-1`} /><button className={subtleButtonClass}>{s.textedAt ? "Text again" : "Text it"}</button></form>
                  <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-slate-500"><a href={links[i] ?? "#"} target="_blank" rel="noreferrer" className="hover:text-slate-900">Sign here now</a><form action={stopSigningAction}><input type="hidden" name="walkthroughId" value={w.id} /><input type="hidden" name="signOffId" value={s.id} /><button className="hover:text-red-600">Stop asking</button></form></div>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {left.map((t) => (
        <form key={t.id} action={askToSignAction} className="mt-3 rounded-xl bg-slate-50 p-4"><input type="hidden" name="walkthroughId" value={w.id} /><input type="hidden" name="tenancyId" value={t.id} /><p className="break-words text-sm font-medium">{t.tenants}</p><p className="tabular text-xs text-slate-500">Tenancy from {dayLabel(londonDay(t.startOn))}</p><button className={`${all.length ? subtleButtonClass : buttonClass} mt-3 py-2`}>Ask them to sign</button></form>
      ))}
      <details className="mt-3">
        <summary className="w-fit cursor-pointer text-sm text-slate-500 hover:text-slate-900">{tenancies.length ? "Ask someone else" : "Ask someone by name"}</summary>
        <form action={askToSignAction} className="mt-3 grid gap-3">
          <input type="hidden" name="walkthroughId" value={w.id} />
          <div><label htmlFor="sign-name" className={labelClass}>Name</label><input id="sign-name" name="name" required maxLength={120} className={`mt-1 ${inputClass}`} /></div>
          <div><label htmlFor="sign-phone" className={labelClass}>Mobile (optional)</label><input id="sign-phone" name="phone" type="tel" className={`mt-1 ${inputClass}`} /></div>
          {tenancies.length ? <div><label htmlFor="sign-tenancy" className={labelClass}>Tenancy</label><select id="sign-tenancy" name="tenancyId" defaultValue={tenancies[0]!.id} className={`mt-1 ${inputClass}`}>{tenancies.map((t) => <option key={t.id} value={t.id}>{t.tenants}</option>)}<option value="">None of these</option></select></div> : null}
          <div><button className={subtleButtonClass}>Ask them</button></div>
        </form>
      </details>
      <p className="mt-3 text-xs text-slate-500">A link shows that whoever had it signed. It doesn&apos;t check who they are, so send each person their own.</p>
    </>
  );
}
