import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { stepsDone } from "@/lib/disposition/rules";
import { displayPhone } from "@/lib/integrations/phone";
import { londonDay } from "@/lib/time";

import { TenancyForm } from "../TenancyForm";

export const metadata = { title: "Add a tenancy" };

export default async function NewTenancyPage({ searchParams }: { searchParams: Promise<{ deal?: string; property?: string }> }) {
  const user = await requireUser();
  const { deal: dealId, property } = await searchParams;
  const [properties, deal] = await Promise.all([
    prisma.property.findMany({ where: { agencyId: user.agencyId, market: "LET" }, select: { id: true, address: true, price: true }, orderBy: { address: "asc" } }),
    dealId ? prisma.deal.findFirst({ where: { id: dealId, agencyId: user.agencyId, market: "LET", tenancy: null } }) : null,
  ]);
  const chosen = properties.find((p) => p.id === (deal?.propertyId ?? property));
  // From Disposition: the offer already says who, how much, and what was done when.
  const steps = stepsDone(deal?.steps);
  const initial: Record<string, string> = {
    propertyId: chosen?.id ?? "",
    rent: chosen ? String(deal?.amount ?? chosen.price) : "",
    rentDay: "1",
    ...(deal ? { tenants: deal.name, phone: deal.phone ? displayPhone(deal.phone) : "", email: deal.email ?? "", startOn: steps.keys ?? "", rightToRentOn: steps.rightToRent ?? "", termsOn: steps.terms ?? "", depositOn: steps.money ?? "" } : {}),
  };
  return (
    <>
      <PageTitle title="Add a tenancy" description={deal ? "Filled in from the offer. Check it, then add the deposit and move-in day." : "Fill in what you know. Tenurage works out what's still due, and when."} />
      <Card className="max-w-2xl p-6"><TenancyForm properties={properties} initial={initial} dealId={deal?.id} today={londonDay()} /></Card>
    </>
  );
}
