import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

import { NewForm } from "./NewForm";

export const metadata = { title: "Start a walkthrough" };

export default async function NewWalkthroughPage({ searchParams }: { searchParams: Promise<{ property?: string }> }) {
  const user = await requireUser();
  const { property } = await searchParams;
  const properties = await prisma.property.findMany({ where: { agencyId: user.agencyId }, select: { id: true, address: true }, orderBy: { address: "asc" } });
  return (
    <>
      <PageTitle title="Start a walkthrough" description="You'll photograph each room with your phone, at the property. Photos can't be uploaded, so what's recorded is what was there." />
      <Card className="max-w-2xl p-6"><NewForm properties={properties} propertyId={properties.some((p) => p.id === property) ? property! : ""} /></Card>
    </>
  );
}
