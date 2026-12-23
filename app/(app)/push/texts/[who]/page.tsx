import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { Badge, Card, inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { mayMarketTo } from "@/lib/directory/marketing";
import { displayPhone, isUkMobile, ukNumber } from "@/lib/integrations/phone";
import { smsSender, stoppedTextsAt } from "@/lib/linkbot/sms";
import { personByKey } from "@/lib/push/people";
import { cn } from "@/lib/utils";

import { Refresh } from "../../../reception/Refresh";
import { CallCard } from "../../CallCard";
import { Composer } from "../../Composer";
import { demoReplyAction } from "../../actions";

export const metadata = { title: "Conversation" };
export const dynamic = "force-dynamic";
const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Every text and call with one person, and the box to send the next. */
export default async function ConversationPage({ params, searchParams }: { params: Promise<{ who: string }>; searchParams: Promise<{ name?: string; error?: string; sent?: string; draft?: string }> }) {
  const user = await requireUser();
  const who = decodeURIComponent((await params).who);
  const { name, error, sent, draft } = await searchParams;
  const p = await personByKey(user.agencyId, who, name);
  if (!p) notFound();
  // Their own record's messages; for anyone else, those with their number that belong to nobody.
  const theirs = p.kind === "team" ? { userId: p.id } : p.kind === "applicant" ? { applicantId: p.id } : { phone: p.phone!, applicantId: null, userId: null };
  const [texts, calls, team, sender, stopped] = await Promise.all([
    prisma.smsMessage.findMany({ where: { agencyId: user.agencyId, ...theirs }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.pushCall.findMany({ where: { agencyId: user.agencyId, ...theirs }, orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.user.findMany({ where: { agencyId: user.agencyId }, select: { id: true, firstName: true } }),
    smsSender(user.agencyId),
    p.phone && p.kind !== "team" ? stoppedTextsAt(user.agencyId, p.phone) : null,
  ]);
  const agreed = p.kind !== "team" && (await mayMarketTo(user.agencyId, p.directory));
  const by = (id: string | null) => team.find((u) => u.id === id)?.firstName ?? null;
  const items = [...texts.map((t) => ({ at: t.createdAt, text: t, call: null })), ...calls.map((c) => ({ at: c.createdAt, text: null, call: c }))].sort((a, b) => a.at.getTime() - b.at.getTime());
  const last = items.at(-1)?.text;
  // In a demo, someone has "texted" and Swarmp Push is answering.
  const answering = !!user.agency.demoForId && last?.direction === "IN" && Date.now() - last.createdAt.getTime() < 45_000;
  const code = texts.find((t) => t.code && t.direction === "OUT" && !texts.some((x) => x.direction === "IN" && x.createdAt > t.createdAt))?.code;
  const ringing = calls.some((c) => !c.endedAt && c.status !== "FAILED" && Date.now() - c.createdAt.getTime() < 5 * 60_000);
  // Clears the box once something of theirs is sent, not when an answer arrives while they're typing.
  const mine = items.filter((i) => (i.text ?? i.call)?.sentById === user.id).length;
  return (
    <div className="space-y-4">
      {ringing || answering ? <Refresh /> : null}
      <Link href="/push/texts" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> All conversations</Link>
      <div>
        <h2 className="flex flex-wrap items-center gap-2 font-display text-lg font-bold text-slate-900">{p.kind === "applicant" ? <Link href={`/applicants/${p.id}`} className="hover:text-brand-700">{p.name}</Link> : p.directory ? <Link href={`/directory/${p.directory}`} className="hover:text-brand-700">{p.name}</Link> : p.name}{stopped ? <Badge tone="slate">Texted STOP</Badge> : null}</h2>
        <p className="text-sm text-slate-500">{[p.role, p.phone ? displayPhone(p.phone) : "No phone number"].filter((x, i, all) => x !== p.name && all.indexOf(x) === i).join(" · ")}{p.kind === "other" && !p.directory ? <> · <Link href={`/directory/new?${new URLSearchParams({ phone: p.phone ?? "", name: p.first })}`} className="font-medium text-slate-900 underline">Add to the Directory</Link></> : null}</p>
      </div>
      <Card className="space-y-2 p-4">
        {items.length === 0 ? <p className="text-sm text-slate-500">No texts or calls yet.</p> : null}
        {items.map(({ text: t, call }) =>
          call ? <CallCard key={call.id} call={call} who={p.first || p.name} by={by(call.sentById)} when={fmt.format(call.createdAt)} /> : t ? (
            <div key={t.id} className={cn("flex", t.direction === "IN" ? "justify-start" : "justify-end")}>
              <div className={cn("max-w-[80%] rounded-2xl px-3 py-2 text-sm", t.direction === "IN" ? "bg-slate-100 text-slate-900" : "bg-slate-900 text-white", t.status === "FAILED" && "bg-red-100 text-red-800")}>
                <p className="whitespace-pre-wrap">{t.body}</p>
                <p className={cn("mt-1 text-[10px]", t.direction === "IN" ? "text-slate-400" : t.status === "FAILED" ? "text-red-700" : "text-white/70")}>{fmt.format(t.createdAt)}{by(t.sentById) ? ` · ${by(t.sentById)}` : ""}{t.status === "FAILED" ? " · not sent" : ""}</p>
              </div>
            </div>
          ) : null,
        )}
      </Card>
      {answering ? <p role="status" className="text-sm text-slate-500">Swarmp Push is answering…</p> : null}
      {error ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {sent === "text" || (sent && ringing) ? <p role="status" className="text-sm text-emerald-700">{sent === "text" ? "Sent." : `Ringing ${p.name} now.`}</p> : null}
      {!p.phone ? <p className="text-sm text-slate-500">Add a phone number for {p.first} to text or call them.</p>
        : stopped ? <p className="text-sm text-slate-500">{p.name} asked for no more texts or calls. They can text START to change that.</p>
        : !sender ? <p className="text-sm text-slate-500">Swarmp Push can&apos;t text or call yet. <Link href="/push/settings" className="font-medium text-slate-900 underline">Check its settings</Link>.</p>
        : <Composer key={mine} person={p.key} name={p.kind === "other" ? (p.first || name || "") : ""} first={p.first || "they"} draft={draft ?? ""} marketing={p.kind === "team" ? null : agreed} canText={p.kind !== "other" || isUkMobile(p.phone)} canCall={sender.from.startsWith("+") && !!ukNumber(p.phone)} />}
      {user.agency.demoForId && p.phone && p.kind !== "team" ? (
        <Card className="border-dashed p-4">
          <form action={demoReplyAction} className="space-y-2">
            <input type="hidden" name="person" value={p.key} />
            <input type="hidden" name="name" value={p.kind === "other" ? (p.first || name || "") : ""} />
            <label htmlFor="as" className="block text-sm font-medium">Reply as {p.first || "them"}</label>
            <p className="text-sm text-slate-500">Only in the demo: see what happens when they text back.{code ? ` “YES ${code}” takes the invitation.` : " Try “Can I see a 2 bed in BS6 this week?”"}</p>
            <div className="flex gap-2"><input key={items.length} id="as" name="body" required maxLength={500} autoComplete="off" className={inputClass} /><button className={subtleButtonClass}>Reply</button></div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
