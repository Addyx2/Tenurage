"use server";

import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth";
import { archivePartner, savePartner } from "@/lib/partners-store";

export interface FormState {
  error?: string;
  values?: Record<string, string>;
  attempt?: number;
}

/** Adds a partner, or saves changes to one when the form has its id. */
export async function savePartnerAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = Object.fromEntries([...form].map(([k, v]) => [k, String(v)]));
  const r = await savePartner(user, values);
  if (!r.ok) return { error: r.error, values, attempt: (prev.attempt ?? 0) + 1 };
  redirect(`/partners/${r.id}`);
}

/** Stops using a partner, or starts again. */
export async function archivePartnerAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const r = await archivePartner(user, String(form.get("partnerId") ?? ""), form.get("archive") === "1");
  redirect(r.ok ? `/partners/${r.id}` : "/partners");
}
