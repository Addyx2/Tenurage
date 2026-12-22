import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { AssetForm } from "@/components/assets/AssetForm";
import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const metadata = { title: "Add to Assets" };

export default async function NewAssetPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const p = await prisma.property.findFirst({ where: { id, agencyId: user.agencyId }, select: { address: true, assets: { select: { room: true }, distinct: ["room"], where: { room: { not: "" } } } } });
  if (!p) notFound();
  return (
    <div className="pt-4 md:pt-8">
      <Link href={`/properties/${id}/assets`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Assets at {street(p.address)}</Link>
      <PageTitle title="Add to Assets" description="Only what it is has to be filled in. Swarmp can look up the rest." />
      <Card className="max-w-2xl p-6"><AssetForm propertyId={id} rooms={p.assets.map((a) => a.room)} /></Card>
    </div>
  );
}
