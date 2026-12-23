import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { tenancyItems } from "@/lib/legals/rules";
import { tenancyFacts } from "@/lib/legals/store";
import { londonDay } from "@/lib/time";

import { NoticeForm } from "./NoticeForm";

export const metadata = { title: "Record a notice" };
export const dynamic = "force-dynamic";

export default async function NoticePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const t = await prisma.tenancy.findFirst({ where: { id, agencyId: user.agencyId }, include: { property: { select: { address: true } } } });
  if (!t) notFound();
  if (t.endOn) redirect(`/legals/${id}`);
  const today = londonDay();
  const facts = tenancyFacts(t);
  const unprotected = tenancyItems(facts, today).some((i) => i.key === "protect" && i.status.state !== "ok" && i.status.state !== "none");
  return (
    <>
      <PageTitle title="Record a notice" description={`For ${t.tenants} at ${street(t.property.address)}. Tenurage works out the earliest date the notice can take effect.`} actions={<Link href={`/legals/${id}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> The tenancy</Link>} />
      <Card className="max-w-2xl p-6"><NoticeForm tenancyId={id} propertyId={t.propertyId} facts={facts} today={today} unprotected={unprotected} /></Card>
    </>
  );
}
