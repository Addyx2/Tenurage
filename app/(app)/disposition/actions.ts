"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth";
import { moveDeal, recordTold, saveOffer, tickStep } from "@/lib/disposition/save";
import { failed, formValues, type FormState } from "@/lib/form-state";
import type { Saved } from "@/lib/swarmp/action";
import { londonDay } from "@/lib/time";

export async function recordOfferAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const v = formValues(form);
  const r = await saveOffer(user, v);
  if (!r.ok) return failed(prev, v, r.error);
  redirect(`/disposition/${r.id}`);
}

function back(id: string, r: Saved): never {
  revalidatePath("/disposition", "layout");
  redirect(`/disposition/${id}${r.ok ? "" : `?error=${encodeURIComponent(r.error)}`}`);
}

/** Accept, decline, withdraw, fall through or complete: the button says which. */
export async function moveDealAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const r = await moveDeal(user, v.dealId ?? "", v.to ?? "", v.note ?? "", v.on);
  if (r.ok) revalidatePath("/properties", "layout");
  back(v.dealId ?? "", r);
}

/** The day the seller or landlord was told about the offer in writing. */
export async function toldAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  back(v.dealId ?? "", await recordTold(user, v.dealId ?? "", v.toldOn ?? ""));
}

export async function stepAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  back(v.dealId ?? "", await tickStep(user, v.dealId ?? "", v.step ?? "", v.done === "1" ? londonDay() : null));
}
