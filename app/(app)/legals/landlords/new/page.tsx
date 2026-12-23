import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { londonDay } from "@/lib/time";

import { LandlordForm } from "../LandlordForm";

export const metadata = { title: "Add a landlord" };

export default async function NewLandlordPage({ searchParams }: { searchParams: Promise<{ property?: string }> }) {
  const user = await requireUser();
  const { property: id } = await searchParams;
  const property = id ? await prisma.property.findFirst({ where: { id, agencyId: user.agencyId }, select: { id: true, address: true, market: true } }) : null;
  return (
    <>
      <PageTitle title={property?.market === "SALE" ? "Add the seller" : "Add a landlord"} description={property ? `For ${street(property.address)}.` : "The person or company that owns the property. Sellers go here too."} />
      <Card className="max-w-2xl p-6"><LandlordForm propertyId={property?.id} today={londonDay()} /></Card>
    </>
  );
}
