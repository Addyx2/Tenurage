import { notFound } from "next/navigation";

import { Badge, Card, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { STATE_TONE } from "@/lib/compliance";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { matterStatus } from "@/lib/legals/owners";
import { matterFacts } from "@/lib/legals/owners-store";
import { londonDay } from "@/lib/time";

import { closeMatterAction } from "../../owner-actions";
import { Back, DocLink, Messages } from "../../parts";
import { matterChoices } from "../choices";
import { MatterForm } from "../MatterForm";

export const metadata = { title: "Legal record" };
export const dynamic = "force-dynamic";

export default async function MatterPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; error?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const m = await prisma.legalMatter.findFirst({ where: { id, agencyId: user.agencyId } });
  if (!m) notFound();
  const status = matterStatus(matterFacts(m), londonDay());
  const initial = { title: m.title, kind: m.kind, propertyId: m.propertyId ?? "", landlordId: m.landlordId ?? "", nextOn: day(m.nextOn) ?? "", nextWhat: m.nextWhat, reference: m.reference, link: m.link ?? "", notes: m.notes };
  return (
    <div className="max-w-2xl pt-4 md:pt-8">
      <Back href="/legals/other">Other legals</Back>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-5 md:mb-8">
        <div className="min-w-0">
          <h1 className="headline break-words text-3xl md:text-[44px]">{m.title}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm"><Badge tone={STATE_TONE[status.state]} className="tabular">{status.label}</Badge>{m.link ? <DocLink href={m.link} /> : null}</div>
        </div>
        <form action={closeMatterAction}><input type="hidden" name="matterId" value={m.id} /><button name="close" value={m.closedOn ? "0" : "1"} className={subtleButtonClass}>{m.closedOn ? "Reopen it" : "It's settled"}</button></form>
      </header>
      <Messages {...await searchParams} />
      <Card className="p-6"><MatterForm matterId={m.id} initial={initial} {...await matterChoices(user.agencyId, m.landlordId)} /></Card>
    </div>
  );
}
