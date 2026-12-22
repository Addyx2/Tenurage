import { after } from "next/server";

import { takeOver } from "@/lib/live/session";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** One server handing a phone call to the next. The word it sends is made for this and works once. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const { id } = await params;
  const { relay } = (await request.json().catch(() => ({}))) as { relay?: unknown };
  const work = typeof relay === "string" ? await takeOver(id, relay, startedAt) : null;
  if (!work) return new Response("Not found", { status: 404 });
  after(work);
  return new Response(null, { status: 204 });
}
