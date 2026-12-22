import { notFound, redirect } from "next/navigation";

import { Capture, CloseUp } from "@/components/walkthroughs/Capture";
import { street } from "@/components/PropertyCard";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

import { addCloseUpAction } from "../../actions";

export const metadata = { title: "Photograph a room" };
export const dynamic = "force-dynamic";

export default async function CapturePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ room?: string; closeup?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { room: roomId, closeup } = await searchParams;
  const w = await prisma.walkthrough.findFirst({ where: { id, agencyId: user.agencyId }, include: { property: { select: { address: true } }, rooms: { select: { id: true, name: true } } } });
  if (!w) notFound();
  if (w.status !== "OPEN") redirect(`/walkthroughs/${id}`);
  const room = w.rooms.find((r) => r.id === roomId);
  if (roomId && !room) notFound();
  const address = street(w.property.address);
  return closeup && room ? <CloseUp walkthroughId={id} address={address} room={room} add={addCloseUpAction.bind(null, id)} /> : <Capture walkthroughId={id} address={address} room={room} taken={w.rooms.map((r) => r.name)} />;
}
