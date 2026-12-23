"use server";

import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { provisionNumber } from "@/lib/linkbot/number";
import { locked } from "@/lib/plans/usage";

const PAGE = "/reception/phone";

/** Gets Reception a UK number of its own. */
export async function getNumberAction(): Promise<void> {
  const user = await requireAdmin();
  const no = await locked(user.agencyId, "phone");
  if (no) redirect(PAGE);
  const bot = await prisma.linkbot.upsert({ where: { agencyId: user.agencyId }, create: { agencyId: user.agencyId }, update: {} });
  const had = bot.receptionNumber;
  const r = await provisionNumber(bot.id, "reception");
  if (r.ok && !had) await recordAudit(user, { action: "reception.number", summary: "Got Reception a phone number" });
  redirect(PAGE);
}

/** Who answers when someone rings it. */
export async function whoAnswersAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  const calls = String(form.get("calls"));
  if (["office", "missed", "swarmp"].includes(calls)) {
    const { count } = await prisma.linkbot.updateMany({ where: { agencyId: user.agencyId, receptionCalls: { not: calls } }, data: { receptionCalls: calls } });
    if (count) await recordAudit(user, { action: "reception.calls", summary: "Changed who answers Reception's number" });
  }
  redirect(`${PAGE}?saved=1`);
}
