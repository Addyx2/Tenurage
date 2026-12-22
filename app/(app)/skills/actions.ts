"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/auth";
import { removeSkill, saveSkill, turnSkill } from "@/lib/skills/store";

export interface FormState {
  error?: string;
  values?: Record<string, string>;
  pages?: string[];
  attempt?: number;
}

/** Adds a skill, or saves changes to the one the form names. */
export async function saveSkillAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireAdmin();
  const text = (k: string) => String(form.get(k) ?? "");
  const values = { name: text("name"), about: text("about"), steps: text("steps") };
  const pages = form.getAll("pages").map(String);
  const r = await saveSkill(user, { key: text("skill") || undefined, ...values, pages });
  if (!r.ok) return { error: r.error, values, pages, attempt: (prev.attempt ?? 0) + 1 };
  revalidatePath("/", "layout");
  redirect(`/skills/${r.id}`);
}

export async function turnSkillAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  const key = String(form.get("skill") ?? "");
  const r = await turnSkill(user, key, form.get("turn") === "on");
  revalidatePath("/", "layout");
  redirect(r.ok ? `/skills/${key}` : "/skills");
}

/** Deletes the agency's own skill, or puts a ready-made one back as it came. */
export async function removeSkillAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  await removeSkill(user, String(form.get("skill") ?? ""));
  revalidatePath("/", "layout");
  redirect("/skills");
}
