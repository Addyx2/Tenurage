"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function saveAgencyAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  if (name.length < 2) redirect("/settings?error=" + encodeURIComponent("Enter the agency's name."));
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 120) || null;
  const phone = String(form.get("phone") ?? "").trim().slice(0, 30) || null;
  await prisma.agency.update({ where: { id: user.agencyId }, data: { name, email, phone } });
  await recordAudit(user, { action: "agency.update", summary: "Changed agency details" });
  revalidatePath("/", "layout");
  redirect("/settings?saved=1");
}
