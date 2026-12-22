import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { readSwarmpChat } from "@/lib/swarmp/chat";

export const dynamic = "force-dynamic";

const gone = () => Response.json({ error: "That conversation isn't there any more." }, { status: 404 });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in again to carry on." }, { status: 401 });
  const chat = await readSwarmpChat(user, (await params).id);
  return chat ? Response.json(chat, { headers: { "Cache-Control": "no-store" } }) : gone();
}

/** Deletes one of their own conversations. Files stay in Docs, and what was approved stays done. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in again to carry on." }, { status: 401 });
  const { count } = await prisma.swarmpChat.deleteMany({ where: { id: (await params).id, userId: user.id, agencyId: user.agencyId } });
  return count ? Response.json({ ok: true }) : gone();
}
