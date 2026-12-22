"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { failed, formValues, type FormState } from "@/lib/form-state";
import { closeNotice, endTenancy, recordPaperwork, saveNotice, saveTenancy } from "@/lib/legals/save";

/** Adds a tenancy, or saves changes to one when the form has its id. */
export async function saveTenancyAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(form);
  const r = await saveTenancy(user, values);
  if (!r.ok) return failed(prev, values, r.error);
  redirect(`/legals/${r.id}?saved=1`);
}

function back(id: string, error?: string): never {
  revalidatePath("/legals", "layout");
  redirect(`/legals/${id}?${error ? `error=${encodeURIComponent(error)}` : "saved=1"}`);
}

/** Records the day one piece of paperwork was done. */
export async function recordDateAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const r = await recordPaperwork(user, v.tenancyId ?? "", v.item ?? "", v.on ?? "");
  back(v.tenancyId ?? "", r.ok ? undefined : r.error);
}

/** Keeps a notice that has been given, once its dates add up. */
export async function saveNoticeAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values: Record<string, string> = { ...formValues(form), grounds: form.getAll("grounds").map(String).join(",") };
  const r = await saveNotice(user, values);
  if (!r.ok) return failed(prev, values, r.error);
  revalidatePath("/legals", "layout");
  redirect(`/legals/${values.tenancyId}?saved=1#notices`);
}

/** Confirms a notice took effect, or withdraws it. */
export async function closeNoticeAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const n = await prisma.legalNotice.findFirst({ where: { id: v.noticeId ?? "", agencyId: user.agencyId }, select: { tenancyId: true } });
  if (!n) redirect("/legals");
  const r = await closeNotice(user, v.noticeId!, v.to === "DONE");
  back(n.tenancyId, r.ok ? undefined : r.error);
}

/** The day the tenancy ended. */
export async function endTenancyAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const r = await endTenancy(user, v.tenancyId ?? "", v.endOn ?? "");
  back(v.tenancyId ?? "", r.ok ? undefined : r.error);
}
