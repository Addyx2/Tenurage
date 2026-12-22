import { z } from "zod";

import { getSessionUser } from "@/lib/auth";
import { startRoom } from "@/lib/walkthroughs/capture";

const body = z.object({ walkthroughId: z.string().max(60), roomId: z.string().max(60).optional(), name: z.string().max(200) });

/** Starts a room: gives back which way to turn and where to look. */
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ ok: false, error: "Sign in again to carry on." }, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "The room couldn't be started." }, { status: 400 });
  return Response.json(await startRoom(user, parsed.data.walkthroughId, parsed.data));
}
