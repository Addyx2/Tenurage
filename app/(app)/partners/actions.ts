"use server";

import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { readPartner } from "@/lib/partners";

export interface FormState {
  error?: string;
  values?: Record<string, string>;
  attempt?: number;
}

/** Adds a partner, or saves changes to one when the form has its id. */
export async function savePartnerAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = Object.fromEntries([...form].map(([k, v]) => [k, String(v)]));
  const fail = (error: string): FormState => ({ error, values, attempt: (prev.attempt ?? 0) + 1 });
  const read = readPartner(values);
  if ("error" in read) return fail(read.error);
  const id = values.recordId ?? "";
  if (id && !(await prisma.partner.findFirst({ where: { id, agencyId: user.agencyId }, select: { id: true } }))) return fail("That partner isn't there any more.");
  const partner = id ? await prisma.partner.update({ where: { id }, data: read.data }) : await prisma.partner.create({ data: { agencyId: user.agencyId, ...read.data } });
  await recordAudit(user, { action: id ? "partner.update" : "partner.create", summary: `${id ? "Edited" : "Added"} partner ${partner.name}`, targetType: "partner", targetId: partner.id });
  redirect(`/partners/${partner.id}`);
}

/** Stops using a partner, or starts again. What refers to them is kept. */
export async function archivePartnerAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("partnerId") ?? "");
  const archive = form.get("archive") === "1";
  const r = await prisma.partner.updateMany({ where: { id, agencyId: user.agencyId }, data: { archivedAt: archive ? new Date() : null } });
  if (!r.count) redirect("/partners");
  await recordAudit(user, { action: archive ? "partner.archive" : "partner.restore", summary: `${archive ? "Stopped" : "Started"} using a partner`, targetType: "partner", targetId: id });
  redirect(`/partners/${id}`);
}
