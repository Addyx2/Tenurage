"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth";
import { saveContact, stillNeeded } from "@/lib/directory/contacts";
import { erase } from "@/lib/directory/rights";
import { failed, formValues, type FormState } from "@/lib/form-state";

/** Adds someone, or saves changes when the form has their id. */
export async function saveContactAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(form);
  const r = await saveContact(user, values);
  if (!r.ok) return failed(prev, values, r.error);
  redirect(`/directory/contact-${r.id}`);
}

export async function stillNeededAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const key = String(form.get("person") ?? "");
  const r = await stillNeeded(user, key);
  revalidatePath("/directory");
  redirect(r.ok ? `/directory/${encodeURIComponent(key)}` : "/directory");
}

export async function eraseAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const key = String(form.get("person") ?? "");
  const r = await erase(user, key);
  revalidatePath("/directory");
  redirect(r.ok ? "/directory?erased=1" : `/directory/${encodeURIComponent(key)}?error=${encodeURIComponent(r.error)}`);
}
