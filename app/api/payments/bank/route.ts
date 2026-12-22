import { NextResponse } from "next/server";

import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { finishBank } from "@/lib/payments/bank";
import { absoluteUrl } from "@/lib/url";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Where the bank sends an admin back to after they give permission, or don't.
// The state has to be one this agency started, and the token works once.
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const to = async (path: string) => NextResponse.redirect(await absoluteUrl(path), { status: 303, headers: { "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" } });
  const user = await getSessionUser();
  if (!user) return to("/login?next=/payments/banks");
  if (user.role !== "ADMIN") return to("/today");
  const r = await finishBank(user.agencyId, q.get("state") ?? "", q.get("error") ? null : (q.get("one-time-token") ?? q.get("oneTimeToken")));
  if (r.ok) await recordAudit(user, { action: "bank.link", summary: "Linked a bank, to read only", targetType: "bankLink", targetId: r.linkId });
  return to(`/payments/banks?${r.ok ? `ok=${encodeURIComponent("Your bank is linked. Now say which accounts rent comes into.")}` : `error=${encodeURIComponent(r.error)}`}`);
}
