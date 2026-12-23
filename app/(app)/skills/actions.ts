"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAdmin, requireUser } from "@/lib/auth";
import { SKILL_FILE_MAX, skillFromFile, type LoadedSkill } from "@/lib/skills/file";
import { allSkills, removeSkill, saveSkill, turnSkill } from "@/lib/skills/store";

export interface FormState {
  error?: string;
  values?: Record<string, string>;
  pages?: string[];
  attempt?: number;
  /** Saved without leaving the page. */
  saved?: { name: string };
}

/** Adds a skill, or saves changes to the one the form names. Goes to its page, unless the form says to stay. */
export async function saveSkillAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireAdmin();
  const text = (k: string) => String(form.get(k) ?? "");
  const values = { name: text("name"), about: text("about"), steps: text("steps") };
  const pages = form.getAll("pages").map(String);
  const r = await saveSkill(user, { key: text("skill") || undefined, ...values, pages });
  if (!r.ok) return { error: r.error, values, pages, attempt: (prev.attempt ?? 0) + 1 };
  revalidatePath("/", "layout");
  if (form.get("stay")) return { saved: { name: values.name.replace(/\s+/g, " ").trim() } };
  redirect(`/skills/${r.id}`);
}

/** What a skill says to do, to read before using it. */
export async function skillStepsAction(key: string): Promise<string | null> {
  const user = await requireUser();
  return (await allSkills(user.agencyId)).find((s) => s.key === key && s.on)?.steps ?? null;
}

/** Reads a file into the form. Nothing is saved until they've looked it over. */
export async function loadSkillAction(form: FormData): Promise<LoadedSkill | { error: string }> {
  await requireAdmin();
  const file = form.get("file");
  if (!(file instanceof File)) return { error: "Choose a file." };
  if (file.size > SKILL_FILE_MAX) return { error: "That file is too big. Skills can be up to 3 MB." };
  return skillFromFile(file.name, new Uint8Array(await file.arrayBuffer()));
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
