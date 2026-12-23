import { z } from "zod";

import { getSessionUser } from "@/lib/auth";
import { finishRoom } from "@/lib/walkthroughs/capture";

const body = z.object({ fov: z.number().min(20).max(120), photos: z.record(z.string().max(60), z.tuple([z.number().min(-720).max(720), z.number().min(-90).max(90), z.number().min(0.3).max(3)])) });

/** The room's last photo is in. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return Response.json({ ok: false, error: "Sign in again to carry on." }, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "The room couldn't be finished." }, { status: 400 });
  return Response.json(await finishRoom(user, (await params).id, parsed.data));
}
