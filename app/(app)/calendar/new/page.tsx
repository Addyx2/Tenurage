import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { isDay } from "@/lib/month";
import { londonDay } from "@/lib/time";

import { eventChoices } from "../choices";
import { EventForm } from "../EventForm";

export const metadata = { title: "Add to Calendar" };
export const dynamic = "force-dynamic";

export default async function NewEventPage({ searchParams }: { searchParams: Promise<{ day?: string; partner?: string; property?: string }> }) {
  const user = await requireUser();
  const { day, partner, property } = await searchParams;
  return (
    <>
      <PageTitle title="Add to Calendar" description="For viewings, open slots on the property's page instead, so applicants can be booked in." />
      <Card className="max-w-2xl p-6"><EventForm {...await eventChoices(user.agencyId)} initial={{ day: isDay(day) ? day : londonDay(), partnerId: partner ?? "", propertyId: property ?? "", userId: user.id }} /></Card>
    </>
  );
}
