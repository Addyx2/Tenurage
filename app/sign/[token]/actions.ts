"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { failed, formValues, type FormState } from "@/lib/form-state";
import { signRecord } from "@/lib/walkthroughs/sign";

/** A tenant signs, from their own link. Nobody is signed in here: the link is what lets them. */
export async function signAction(token: string, prev: FormState, form: FormData): Promise<FormState> {
  const v = formValues(form);
  const rooms = form.getAll("room").map(String);
  const notes = form.getAll("note").map((text, i) => ({ room: rooms[i] || null, text: String(text) })).slice(0, 40);
  if (v.agree !== "on") return failed(prev, v, "Tick the box to say you've looked through it.");
  const r = await signRecord(String(token), { signedName: v.signedName ?? "", notes, browser: (await headers()).get("user-agent") ?? "" });
  if (!r.ok) return failed(prev, v, r.error);
  revalidatePath(`/sign/${token}`);
  return { attempt: (prev.attempt ?? 0) + 1 };
}
