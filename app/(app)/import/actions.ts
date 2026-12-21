"use server";

import { revalidatePath } from "next/cache";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { decodeCsv } from "@/lib/csv";
import { importApplicants, importProperties, type ImportResult } from "@/lib/import";

export type ImportState = { result?: ImportResult; kind?: "applicants" | "properties" };

export async function importAction(_prev: ImportState, form: FormData): Promise<ImportState> {
  const user = await requireUser();
  const kind = form.get("kind") === "properties" ? "properties" : "applicants";
  const fail = (error: string): ImportState => ({ kind, result: { ok: false, error } });
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Choose a file first.");
  const bytes = await file.arrayBuffer();
  // An .xlsx is a zip, an old .xls an OLE file: neither is text.
  const head = new Uint8Array(bytes.slice(0, 2));
  if ((head[0] === 0x50 && head[1] === 0x4b) || (head[0] === 0xd0 && head[1] === 0xcf)) return fail("That's an Excel file. In Excel, choose File, Save As, then CSV UTF-8, and import that.");
  if (kind === "applicants" && form.get("agreed") !== "on") return fail("Confirm these people have agreed to hear from you by text.");
  const fallback = form.get("market") === "SALE" ? "SALE" : "LET";
  const result = await (kind === "properties" ? importProperties : importApplicants)(user.agencyId, decodeCsv(bytes), fallback);
  if (result.ok && result.added) await recordAudit(user, { action: `${kind}.import`, summary: `Imported ${result.added} ${kind} from a spreadsheet` });
  revalidatePath(`/${kind}`);
  return { kind, result };
}
