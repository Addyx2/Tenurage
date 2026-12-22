import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { Card, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { londonDay } from "@/lib/time";

import { deleteEventAction } from "../actions";
import { eventChoices } from "../choices";
import { EventForm } from "../EventForm";

export const metadata = { title: "Appointment" };
export const dynamic = "force-dynamic";

const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const e = await prisma.calendarEvent.findFirst({ where: { id, agencyId: user.agencyId } });
  if (!e) notFound();
  const day = londonDay(e.startAt);
  return (
    <>
      <Link href={`/calendar?day=${day}`} className="mt-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900 md:mt-8"><ArrowLeft className="h-4 w-4" /> Calendar</Link>
      <PageTitle title={e.title} actions={<form action={deleteEventAction}><input type="hidden" name="eventId" value={e.id} /><button className={`${subtleButtonClass} hover:border-red-300 hover:text-red-700`}>Delete</button></form>} />
      <Card className="max-w-2xl p-6">
        <EventForm id={e.id} {...await eventChoices(user.agencyId, e)} initial={{ title: e.title, day, ...(e.allDay ? { allDay: "on" } : { from: hm.format(e.startAt), to: hm.format(e.endAt) }), notes: e.notes, propertyId: e.propertyId ?? "", partnerId: e.partnerId ?? "", userId: e.userId ?? "" }} />
      </Card>
    </>
  );
}
