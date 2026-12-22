import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";

import { PartnerForm } from "../../PartnerForm";

export const metadata = { title: "Edit partner" };
export const dynamic = "force-dynamic";

export default async function EditPartnerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const p = await prisma.partner.findFirst({ where: { id, agencyId: user.agencyId } });
  if (!p) notFound();
  return (
    <>
      <PageTitle title={`Edit ${p.name}`} actions={<Link href={`/partners/${p.id}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Back</Link>} />
      <Card className="max-w-2xl p-6">
        <PartnerForm id={p.id} initial={{ name: p.name, kind: p.kind, trade: p.trade, contact: p.contact, phone: p.phone ? displayPhone(p.phone) : "", email: p.email ?? "", website: p.website ?? "", areas: p.areas.join(", "), notes: p.notes }} />
      </Card>
    </>
  );
}
