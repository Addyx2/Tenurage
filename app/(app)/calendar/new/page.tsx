import Link from "next/link";

import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isDay } from "@/lib/month";
import { londonDay } from "@/lib/time";
import { cn } from "@/lib/utils";

import { eventChoices } from "../choices";
import { EventForm } from "../EventForm";
import { ViewingForm } from "../ViewingForm";

export const metadata = { title: "Add to Calendar" };
export const dynamic = "force-dynamic";

export default async function NewEventPage({ searchParams }: { searchParams: Promise<{ day?: string; partner?: string; property?: string; kind?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const day = isDay(sp.day) ? sp.day : londonDay();
  const viewing = sp.kind === "viewing";
  const [choices, applicants] = await Promise.all([
    eventChoices(user.agencyId),
    viewing ? prisma.applicant.findMany({ where: { agencyId: user.agencyId, status: { not: "ARCHIVED" } }, select: { id: true, firstName: true, lastName: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }] }) : [],
  ]);
  const kept = { day, ...(sp.property ? { property: sp.property } : {}) };
  const tab = (label: string, on: boolean, extra: Record<string, string>) => <Link href={`/calendar/new?${new URLSearchParams({ ...kept, ...extra })}`} aria-current={on ? "page" : undefined} className={cn("rounded-full px-3.5 py-1.5 text-sm", on ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600 hover:text-slate-900")}>{label}</Link>;
  return (
    <>
      <PageTitle title="Add to Calendar" />
      <nav aria-label="Category" className="mb-4 flex gap-1.5">{tab("Appointment", !viewing, {})}{tab("Viewing", viewing, { kind: "viewing" })}</nav>
      <Card className="max-w-2xl p-6">
        {viewing ? (
          <ViewingForm properties={choices.properties} applicants={applicants.map((a) => ({ id: a.id, label: `${a.firstName} ${a.lastName}` }))} initial={{ day, propertyId: sp.property ?? "" }} />
        ) : (
          <EventForm {...choices} initial={{ day, partnerId: sp.partner ?? "", propertyId: sp.property ?? "", userId: user.id }} />
        )}
      </Card>
    </>
  );
}
