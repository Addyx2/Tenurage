import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { readFile } from "@/lib/files/store";
import { matchPhoto } from "@/lib/walkthroughs/capture";

type Props = { params: Promise<{ id: string }> };

/**
 * A walkthrough's photo, for its agency, or with ?tour= for anyone a tour is
 * shared with. Sent from here rather than by a link to storage, because the 3D
 * view can't use pictures from another site.
 */
export async function GET(request: Request, { params }: Props) {
  const { id } = await params;
  const token = new URL(request.url).searchParams.get("tour");
  const user = token ? null : await getSessionUser();
  if (!token && !user) return new Response("Sign in", { status: 401 });
  const photo = await prisma.walkthroughPhoto.findFirst({
    where: { id, matchedAt: { not: null }, ...(user ? { room: { walkthrough: { agencyId: user.agencyId } } } : { shot: { gte: 0 }, room: { walkthrough: { shareToken: token!, kind: "tour", status: "LOCKED" } } }) },
    select: { fileId: true, room: { select: { walkthrough: { select: { agencyId: true } } } } },
  });
  const file = photo && (await readFile(photo.room.walkthrough.agencyId, photo.fileId));
  if (!file) return new Response("Not found", { status: 404 });
  // A photo never changes. A shared one is kept for less time, so turning a link off soon tells.
  return new Response(Buffer.from(file.bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": `private, max-age=${user ? 86_400 : 600}`, "X-Content-Type-Options": "nosniff" } });
}

/** The photo has been sent: check it's the one that was taken. */
export async function POST(_request: Request, { params }: Props) {
  const user = await getSessionUser();
  if (!user) return Response.json({ ok: false, error: "Sign in again to carry on." }, { status: 401 });
  return Response.json(await matchPhoto(user, (await params).id));
}
