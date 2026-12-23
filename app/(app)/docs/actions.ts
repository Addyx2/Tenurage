"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { deleteFile, fileInfo } from "@/lib/files/store";
import { draftDocument, type DocKind } from "@/lib/docs";

export async function draftAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const kind = String(form.get("kind")) as DocKind;
  if (!["particulars", "viewing_confirmation", "letter"].includes(kind)) return;
  const r = await draftDocument(user.agencyId, user.id, { kind, propertyId: String(form.get("propertyId") ?? "") || undefined, brief: String(form.get("brief") ?? "") || undefined });
  if (!r.ok) redirect(`/docs/new?error=${encodeURIComponent(r.error)}`);
  await recordAudit(user, { action: "docs.draft", summary: `Drafted ${r.title}`, targetType: "document", targetId: r.id });
  redirect(`/docs/${r.id}`);
}

export const saveDocAction = async (form: FormData) => saveDoc(form, "DRAFT");
export const saveFinalDocAction = async (form: FormData) => saveDoc(form, "FINAL");

async function saveDoc(form: FormData, status: "DRAFT" | "FINAL"): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("recordId") ?? "");
  await prisma.document.updateMany({ where: { id, agencyId: user.agencyId }, data: { title: String(form.get("title") ?? "").slice(0, 200), body: String(form.get("body") ?? "").slice(0, 20_000), status } });
  revalidatePath(`/docs/${id}`);
  redirect(`/docs/${id}?saved=1`);
}

/** A file's name and the property it's about. */
export async function saveFileAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const file = await fileInfo(user.agencyId, String(form.get("recordId") ?? ""));
  if (!file) redirect("/docs");
  // Its ending says what it is, so that stays.
  const ext = file.name.slice(file.name.lastIndexOf("."));
  const typed = String(form.get("name") ?? "").replace(/[/\\\u0000-\u001f]/g, " ").trim();
  const stem = (typed.toLowerCase().endsWith(ext.toLowerCase()) ? typed.slice(0, -ext.length) : typed).trim().slice(0, 140);
  const wanted = String(form.get("propertyId") ?? "");
  const property = wanted ? await prisma.property.findFirst({ where: { id: wanted, agencyId: user.agencyId }, select: { id: true } }) : null;
  await prisma.file.updateMany({ where: { id: file.id, agencyId: user.agencyId }, data: { name: stem ? stem + ext : file.name, propertyId: property?.id ?? null } });
  revalidatePath("/docs", "layout");
  redirect(`${file.href}?saved=1`);
}

export async function deleteFileAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("recordId") ?? "");
  const r = await deleteFile(user.agencyId, id);
  if (!r.ok) redirect(`/docs/files/${encodeURIComponent(id)}?error=${encodeURIComponent(r.error)}`);
  await recordAudit(user, { action: "docs.delete", summary: `Deleted ${r.name} from Docs`, targetType: "file", targetId: id });
  revalidatePath("/docs", "layout");
  redirect("/docs?deleted=1");
}
