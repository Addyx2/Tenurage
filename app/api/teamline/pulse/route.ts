import { NextResponse } from "next/server";

import { getSessionUser } from "@/lib/auth";
import { teamlinePulse } from "@/lib/teamline/pulse";

export const dynamic = "force-dynamic";

/** Asked every few seconds by an open page: has anything changed in this person's inbox or chats? */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Signed out" }, { status: 401 });
  const { stamp } = await teamlinePulse(user.id, user.agencyId);
  return NextResponse.json({ stamp }, { headers: { "Cache-Control": "no-store" } });
}
