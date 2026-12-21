import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

import { PropertyForm } from "../../PropertyForm";

export const metadata = { title: "Edit property" };
export const dynamic = "force-dynamic";

export default async function EditPropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const p = await prisma.property.findFirst({ where: { id, agencyId: user.agencyId } });
  if (!p) notFound();
  return (
    <>
      <PageTitle title={`Edit ${street(p.address)}`} actions={<Link href={`/properties/${p.id}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Back</Link>} />
      {p.reapitId ? <p className="mb-4 max-w-2xl rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">This property comes from Reapit. Change it there: the next daily sync replaces everything here except its features and photos.</p> : null}
      <Card className="max-w-2xl p-6">
        <PropertyForm id={p.id} initial={{ market: p.market, kind: p.kind, address: p.address, postcode: p.postcode, bedrooms: String(p.bedrooms), price: String(p.price), summary: p.summary, features: p.features.join("\n") }} />
      </Card>
    </>
  );
}
