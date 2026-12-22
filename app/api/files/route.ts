import { z } from "zod";

import { getSessionUser } from "@/lib/auth";
import { startUpload } from "@/lib/files/store";
import { UPLOAD_SOURCES } from "@/lib/files/types";

const body = z.object({ name: z.string().max(500), type: z.string().max(200).optional(), size: z.number(), source: z.string().refine((s): s is (typeof UPLOAD_SOURCES)[number] => (UPLOAD_SOURCES as string[]).includes(s)), propertyId: z.string().max(60).optional() });

/** Starts an upload from the browser: see lib/files/upload.ts for the steps. */
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ ok: false, error: "Sign in again to upload files." }, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "That file couldn't be saved." }, { status: 400 });
  return Response.json(await startUpload(user.agencyId, { ...parsed.data, userId: user.id }));
}
