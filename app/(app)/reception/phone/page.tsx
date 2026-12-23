import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";
import { ASSISTANT } from "@/lib/assistant";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone, ukNumber } from "@/lib/integrations/phone";
import { liveReady } from "@/lib/live/openai";
import { NOT_TOLD } from "@/lib/live/steps";
import { locked } from "@/lib/plans/usage";
import { TEAMLINE } from "@/lib/reception/triage";

import { getNumberAction, whoAnswersAction } from "./actions";

export const metadata = { title: "Reception's phone" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const panel = "rounded-card border border-line bg-white p-5 md:p-7";
const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const h2 = "text-lg font-semibold tracking-[-0.01em]";

/** Reception's own phone number, and who picks up. */
export default async function ReceptionPhonePage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const user = await requireUser();
  const { saved } = await searchParams;
  const [bot, noPhone] = await Promise.all([prisma.linkbot.findUnique({ where: { agencyId: user.agencyId } }), locked(user.agencyId, "phone")]);
  const admin = user.role === "ADMIN";
  const number = bot?.receptionNumberStatus === "active" ? bot.receptionNumber : null;
  const live = liveReady();
  const office = ukNumber(user.agency.phone);
  const last = number && live ? await prisma.liveCall.findFirst({ where: { agencyId: user.agencyId, line: number }, orderBy: { createdAt: "desc" }, select: { createdAt: true, phone: true, error: true, answeredAt: true } }) : null;
  return (
    <>
      <Link href="/reception" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Reception</Link>
      <h1 className="headline mb-6 text-3xl md:mb-8 md:text-[44px]">Reception&apos;s phone</h1>
      {saved ? <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Saved.</p> : null}
      <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
        <section className={panel}>
          <h2 className={h2}>Its number</h2>
          {number ? (
            <>
              <p className="mt-3 font-display text-3xl font-bold">{displayPhone(number)}</p>
              <p className="mt-3 text-sm text-slate-500">Put it on your website, listings and boards. People can ring it or text it, and either way they land in Reception.</p>
              <p className="mt-2 text-sm text-slate-500">To keep the number you have now, ask your phone company to divert its calls here{office ? ", or only the ones nobody answers" : ""}.</p>
            </>
          ) : noPhone ? (
            <p className="mt-3 text-sm text-slate-500">{noPhone}</p>
          ) : (
            <>
              <p className="mt-3 text-sm text-slate-500">{bot?.receptionNumberError ?? "A UK mobile number for people getting in touch with you, separate from the one Swarmp Push uses."}</p>
              {admin ? <form action={getNumberAction} className="mt-4"><button className={buttonClass}>{bot?.receptionNumberError ? "Try again" : "Get a number"}</button></form> : <p className="mt-3 text-sm text-slate-500">An admin can get one.</p>}
            </>
          )}
        </section>
        {number ? (
          <section className={panel}>
            <h2 className={h2}>Who picks up</h2>
            {!live || noPhone ? (
              <p className="mt-3 text-sm text-slate-500">Callers are put through to the office. {noPhone ?? `${ASSISTANT} can't answer the phone yet: that isn't switched on in Tenurage.`}</p>
            ) : (
              <form action={whoAnswersAction} className="mt-3">
                <fieldset disabled={!admin}>
                  <label className={labelClass} htmlFor="calls">When someone rings</label>
                  <select id="calls" name="calls" defaultValue={bot!.receptionCalls} className={`mt-1 ${inputClass}`}>
                    <option value="swarmp">{ASSISTANT} answers</option>
                    <option value="missed">Ring the office, and {ASSISTANT} answers if nobody does</option>
                    <option value="office">Put them through to the office</option>
                  </select>
                  <p className="mt-3 text-sm text-slate-500">{ASSISTANT} says it&apos;s an AI, then talks with them: it answers questions about your properties, books viewings, repairs and appointments, and puts them through when they ask for a person. Each call is written up in Reception, and anything left to do goes to {TEAMLINE}.</p>
                  {office ? null : <p className="mt-2 text-sm text-amber-800">Add your office phone in <Link href="/settings" className="font-medium underline">Settings</Link>, so people can be put through to you.</p>}
                  {admin ? <button className={`mt-4 ${buttonClass}`}>Save</button> : <p className="mt-3 text-xs text-slate-500">Only an admin can change this.</p>}
                </fieldset>
              </form>
            )}
          </section>
        ) : null}
        {last ? (
          <section className={panel}>
            <h2 className={h2}>Last call to {ASSISTANT}</h2>
            <p className="mt-3 text-sm text-slate-500">{last.phone ? displayPhone(last.phone) : "A withheld number"}, {when.format(last.createdAt)}.</p>
            {last.error ? (
              <>
                <p className="mt-2 text-sm text-red-700">{ASSISTANT} couldn&apos;t pick up: {last.error}.</p>
                {last.error.startsWith(NOT_TOLD) ? <p className="mt-2 text-sm text-slate-500">In OpenAI, check that the project has a webhook for incoming live calls, pointing at Tenurage, and that phone calls are allowed.</p> : null}
              </>
            ) : <p className="mt-2 text-sm text-slate-500">{last.answeredAt ? `${ASSISTANT} picked up.` : `${ASSISTANT} hasn't picked up yet.`}</p>}
          </section>
        ) : null}
      </div>
    </>
  );
}
