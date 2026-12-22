"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { failed, formValues, type FormState } from "@/lib/form-state";
import { addRepairNote, arrangeRepair, closeRepair, reopenRepair, saveRepair } from "@/lib/maintenance/store";

/** Logs a repair, or saves changes to one when the form has its id. */
export async function saveRepairAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(form);
  const r = await saveRepair(user, values);
  if (!r.ok) return failed(prev, values, r.error);
  redirect(`/maintenance/${r.id}`);
}

function back(id: string, error?: string): never {
  revalidatePath("/maintenance");
  redirect(`/maintenance/${id}${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

/** What's recorded at a property, to say which of it needs fixing. `keep` is the one already chosen, even if it has gone since. */
export async function assetsAt(propertyId: string, keep = ""): Promise<{ id: string; name: string }[]> {
  const user = await requireUser();
  const rows = await prisma.asset.findMany({ where: { agencyId: user.agencyId, propertyId: String(propertyId), OR: [{ status: "HERE" }, { id: String(keep) }] }, select: { id: true, name: true, room: true, brand: true }, orderBy: { name: "asc" } });
  return rows.map((a) => ({ id: a.id, name: [[a.brand, a.name].filter(Boolean).join(" "), a.room].filter(Boolean).join(", ") }));
}

/** Who does the work, and when they visit. */
export async function arrangeAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const id = v.repairId ?? "";
  const r = await arrangeRepair(user, id, v);
  back(id, r.ok ? undefined : r.error);
}

export async function addNoteAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  await addRepairNote(user, v.repairId ?? "", v.body ?? "");
  back(v.repairId ?? "");
}

/** Closes a repair: fixed, with what it cost, or not needed, with why. */
export async function closeRepairAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const id = v.repairId ?? "";
  const r = await closeRepair(user, id, v);
  back(id, r.ok ? undefined : r.error);
}

export async function reopenRepairAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("repairId") ?? "");
  await reopenRepair(user, id);
  back(id);
}
