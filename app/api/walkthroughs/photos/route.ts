import { z } from "zod";

import { getSessionUser } from "@/lib/auth";
import { claimPhoto } from "@/lib/walkthroughs/capture";

const angle = z.number().min(-360).max(360);
const body = z.object({
  roomId: z.string().max(60),
  shot: z.number().int().min(-1).max(100),
  yaw: angle, pitch: angle, roll: angle,
  width: z.number().int().min(200).max(5000), height: z.number().int().min(200).max(5000), size: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  takenAt: z.coerce.date(),
  lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional(), accuracy: z.number().min(0).max(1e7).optional(),
  camera: z.string().max(300),
});

/** A photo has just been taken: its fingerprint, before the photo itself. */
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ ok: false, error: "Sign in again to carry on." }, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "That photo couldn't be recorded." }, { status: 400 });
  return Response.json(await claimPhoto(user, parsed.data));
}
