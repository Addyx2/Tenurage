import { notFound, redirect } from "next/navigation";

import { PageTitle } from "@/components/PageTitle";
import { ShapeEditor } from "@/components/walkthroughs/ShapeEditor";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { viewRoom } from "@/lib/walkthroughs/view";

import { saveShapeAction } from "../../../actions";

export const metadata = { title: "A room's shape" };
export const dynamic = "force-dynamic";

export default async function RoomShapePage({ params }: { params: Promise<{ id: string; roomId: string }> }) {
  const user = await requireUser();
  const { id, roomId } = await params;
  const w = await prisma.walkthrough.findFirst({ where: { id, agencyId: user.agencyId }, include: { rooms: { where: { doneAt: { not: null } }, orderBy: { position: "asc" }, include: { photos: { orderBy: { shot: "asc" } } } } } });
  const room = w?.rooms.find((r) => r.id === roomId);
  if (!w || !room) notFound();
  if (w.status !== "OPEN") redirect(`/walkthroughs/${id}`);
  return (
    <>
      <PageTitle title={`${room.name}.`} subtitle="Give it its shape." />
      <ShapeEditor room={viewRoom(room)} others={w.rooms.filter((r) => r.id !== roomId).map((r) => ({ id: r.id, name: r.name }))} back={`/walkthroughs/${id}`} save={saveShapeAction.bind(null, roomId)} />
    </>
  );
}
