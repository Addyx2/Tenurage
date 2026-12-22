"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { lookUp, nameFromPhotos } from "@/lib/assets/lookup";
import { checkRecalls } from "@/lib/assets/recalls";
import { assetBack, assetGone, clearRecall, confirmAssets, deleteAsset, saveAsset, saveCover, setAssetFoundPrice, setAssetTypedPrice, settleFound } from "@/lib/assets/store";
import { bringIn } from "@/lib/assets/walkthroughs";
import { requireUser } from "@/lib/auth";
import { failed, formValues, type FormState } from "@/lib/form-state";
import { priceStep, type PriceState } from "@/lib/walkthroughs/price-step";

const listOf = (propertyId: string) => `/properties/${propertyId}/assets`;
type Did = { ok: true; id: string } | { ok: false; error: string };
/** Back to where it was pressed, with what went wrong if anything did. */
function back(path: string, r: Did, hash = "", said = ""): never {
  revalidatePath("/properties/[id]/assets", "layout");
  redirect(`${path}${r.ok ? (said ? `?done=${encodeURIComponent(said)}` : "") : `?error=${encodeURIComponent(r.error)}`}${hash}`);
}
const pageOf = (v: Record<string, string>) => `${listOf(v.propertyId ?? "")}/${v.assetId ?? ""}`;

export async function saveAssetAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const v = formValues(form);
  const r = await saveAsset(user, v);
  if (!r.ok) return failed(prev, v, r.error);
  revalidatePath("/properties/[id]/assets", "layout");
  redirect(`${listOf(v.propertyId ?? "")}/${r.id}`);
}

export async function assetPriceAction(prev: PriceState, form: FormData): Promise<PriceState> {
  const user = await requireUser();
  const { state, savedOn } = await priceStep(user.agencyId, "assets", prev, formValues(form), { found: (id, p) => setAssetFoundPrice(user, id, p), typed: (id, v) => setAssetTypedPrice(user, id, v) });
  if (savedOn) revalidatePath("/properties/[id]/assets", "layout");
  return state;
}

export async function confirmAssetsAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  back(listOf(v.propertyId ?? ""), await confirmAssets(user, v.propertyId ?? "", v.assetId || undefined));
}

/** Removes something Swarmp suggested, or for an admin, a mistake. */
export async function deleteAssetAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const r = await deleteAsset(user, v.assetId ?? "");
  back(r.ok ? listOf(v.propertyId ?? "") : pageOf(v), r);
}

export async function goneAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  back(pageOf(v), await assetGone(user, v.assetId ?? "", { on: v.on, why: v.why ?? "" }));
}

export async function backAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  back(pageOf(v), await assetBack(user, v.assetId ?? ""));
}

export async function lookUpAction(assetId: string): Promise<{ error?: string; found?: boolean }> {
  const user = await requireUser();
  const r = await lookUp(user.agencyId, String(assetId));
  if (!r.ok) return { error: r.error };
  revalidatePath("/properties/[id]/assets", "layout");
  return { found: r.found };
}

export async function settleFoundAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  back(v.from === "list" ? listOf(v.propertyId ?? "") : pageOf(v), await settleFound(user, v.assetId ?? "", v.use === "yes"), v.from === "list" ? "#found" : "");
}

export async function photosAction(propertyId: string, fileIds: string[], room: string): Promise<{ error?: string; found?: number }> {
  const user = await requireUser();
  const r = await nameFromPhotos(user, String(propertyId), fileIds.map(String).slice(0, 8), String(room).trim().slice(0, 60));
  if (!r.ok) return { error: r.error };
  revalidatePath(listOf(propertyId));
  return { found: r.found };
}

export async function bringInAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const choices = Object.fromEntries(Object.entries(v).flatMap(([k, c]) => (k.startsWith("item:") ? [[k.slice(5), c]] : [])));
  const r = await bringIn(user, v.propertyId ?? "", choices);
  const said = r.ok ? [r.added ? `Added ${r.added}.` : "", r.linked ? `Matched ${r.linked} to what was there.` : ""].filter(Boolean).join(" ") : "";
  back(listOf(v.propertyId ?? ""), r, "", said);
}

export async function clearRecallAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  back(pageOf(v), await clearRecall(user, v.assetId ?? "", v.url ?? ""), "#recalls");
}

export async function checkRecallsAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const n = await checkRecalls(user.agencyId, v.assetId ?? "");
  back(pageOf(v), n === null ? { ok: false, error: "GOV.UK didn't answer. Try again in a few minutes." } : { ok: true, id: v.assetId ?? "" }, "#recalls");
}

export async function saveCoverAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const v = formValues(form);
  const r = await saveCover(user, v.propertyId ?? "", v);
  if (!r.ok) return failed(prev, v, r.error);
  revalidatePath(listOf(v.propertyId ?? ""));
  return { attempt: (prev.attempt ?? 0) + 1 };
}
