import Link from "next/link";
import { MessageSquareText, Phone } from "lucide-react";

import { Badge, Card, EmptyState, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { OPT_WORD } from "@/lib/linkbot/sms";
import { phoneKey } from "@/lib/push/people";
import { TEAMLINE } from "@/lib/reception/triage";

export const metadata = { title: "Swarmp Push conversations" };
export const dynamic = "force-dynamic";
const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

interface Line {
  key: string;
  name: string;
  tag: string | null;
  last: string;
  call: boolean;
  at: Date;
}

/** One line per person, newest first, with the last text or call. */
export default async function ConversationsPage() {
  const user = await requireUser();
  const mine = { agencyId: user.agencyId };
  const latest = { orderBy: { createdAt: "desc" as const }, take: 60 };
  const nobody = { applicantId: null, userId: null };
  const [a, u, o, ca, cu, co, team] = await Promise.all([
    prisma.smsMessage.findMany({ where: { ...mine, applicantId: { not: null } }, distinct: ["applicantId"], ...latest }),
    prisma.smsMessage.findMany({ where: { ...mine, userId: { not: null } }, distinct: ["userId"], ...latest }),
    // People who've only texted in are Reception's: here once someone has texted them.
    prisma.smsMessage.findMany({ where: { ...mine, ...nobody, direction: "OUT" }, distinct: ["phone"], ...latest }),
    prisma.pushCall.findMany({ where: { ...mine, applicantId: { not: null } }, distinct: ["applicantId"], ...latest }),
    prisma.pushCall.findMany({ where: { ...mine, userId: { not: null } }, distinct: ["userId"], ...latest }),
    prisma.pushCall.findMany({ where: { ...mine, ...nobody }, distinct: ["phone"], ...latest }),
    prisma.user.findMany({ where: { ...mine, deactivatedAt: null }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  const phones = [...new Set([...o, ...co].map((m) => m.phone))];
  const [applicants, partners, enquiries, answers] = await Promise.all([
    prisma.applicant.findMany({ where: { ...mine, id: { in: [...a, ...ca].map((m) => m.applicantId!) } }, select: { id: true, firstName: true, lastName: true, smsOptOutAt: true } }),
    prisma.partner.findMany({ where: { ...mine, phone: { in: phones } }, select: { name: true, phone: true } }),
    prisma.enquiry.findMany({ where: { ...mine, phone: { in: phones }, name: { not: "" } }, select: { name: true, phone: true } }),
    prisma.smsMessage.findMany({ where: { ...mine, ...nobody, phone: { in: phones }, direction: "IN", OR: [{ code: null }, { code: { not: OPT_WORD } }] }, distinct: ["phone"], ...latest }),
  ]);
  const lines = new Map<string, Line>();
  const add = (key: string, name: string | undefined, tag: string | null, last: string, call: boolean, at: Date) => {
    const before = lines.get(key);
    if (name && (!before || before.at < at)) lines.set(key, { key, name, tag, last, call, at });
  };
  const full = (p: { firstName: string; lastName: string } | undefined) => p && `${p.firstName} ${p.lastName}`;
  const nameFor = (phone: string) => partners.find((p) => p.phone === phone)?.name || co.find((c) => c.phone === phone)?.name || enquiries.find((e) => e.phone === phone)?.name || displayPhone(phone);
  for (const [messages, call] of [[[...a, ...u, ...o, ...answers].map((m) => ({ ...m, last: `${m.direction === "IN" ? "" : "You: "}${m.body}` })), false], [[...ca, ...cu, ...co].map((c) => ({ ...c, last: c.reply ? `Answered: ${c.reply}` : c.message })), true]] as const) {
    for (const m of messages) {
      const who = applicants.find((x) => x.id === m.applicantId);
      if (m.applicantId) add(m.applicantId, full(who), who?.smsOptOutAt ? "Texted STOP" : null, m.last, call, m.createdAt);
      else if (m.userId) add(`user-${m.userId}`, full(team.find((x) => x.id === m.userId)), TEAMLINE, m.last, call, m.createdAt);
      else add(phoneKey(m.phone), nameFor(m.phone), null, m.last, call, m.createdAt);
    }
  }
  const all = [...lines.values()].sort((x, y) => y.at.getTime() - x.at.getTime());
  if (all.length === 0) return <EmptyState icon={MessageSquareText} title="No conversations yet" description="Texts and calls appear here, one conversation per person." action={<Link href="/push/new" className={buttonClass}>Text or call someone</Link>} />;
  return (
    <Card className="divide-y divide-slate-100">
      {all.map((l) => (
        <Link key={l.key} href={`/push/texts/${l.key}`} className="flex items-start justify-between gap-4 px-4 py-3 hover:bg-slate-50">
          <span className="min-w-0">
            <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">{l.name}{l.tag ? <Badge tone="slate">{l.tag}</Badge> : null}</span>
            <span className="flex items-center gap-1.5 text-sm text-slate-500">{l.call ? <Phone className="h-3.5 w-3.5 shrink-0" aria-label="Call" /> : null}<span className="truncate">{l.last}</span></span>
          </span>
          <span className="shrink-0 text-xs text-slate-400">{fmt.format(l.at)}</span>
        </Link>
      ))}
    </Card>
  );
}
