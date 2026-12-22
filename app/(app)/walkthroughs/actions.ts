"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth";
import { failed, formValues, type FormState } from "@/lib/form-state";
import type { Door, Point } from "@/lib/walkthroughs/geometry";
import { openPrice, priceFromShop, sealPrice, searchPrices } from "@/lib/walkthroughs/prices";
import { recogniseRoom } from "@/lib/walkthroughs/recognise";
import { checkSeal } from "@/lib/walkthroughs/seal";
import { confirmItems, createWalkthrough, deleteItem, deleteRoom, deleteWalkthrough, lockWalkthrough, saveItem, saveShape, setFoundPrice, setTypedPrice, shareTour } from "@/lib/walkthroughs/store";
import { z } from "zod";

export async function createAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(form);
  const r = await createWalkthrough(user, values);
  if (!r.ok) return failed(prev, values, r.error);
  redirect(`/walkthroughs/${r.id}`);
}

const page = (id: string) => `/walkthroughs/${id}`;
type Did = { ok: true; id: string } | { ok: false; error: string };
/** Back to the walkthrough, with what went wrong if anything did. */
function back(id: string, r: Did, hash = ""): never {
  revalidatePath(page(id));
  redirect(`${page(id)}${r.ok ? "" : `?error=${encodeURIComponent(r.error)}`}${hash}`);
}

const point = z.tuple([z.number().min(-60).max(60), z.number().min(-60).max(60)]);
const shapeInput = z.object({ corners: z.array(point).max(12), cameraHeight: z.number().min(0.5).max(2.2), ceiling: z.number().min(1.5).max(8), doors: z.array(z.object({ yaw: z.number().min(-720).max(720), to: z.string().max(60) })).max(30) });
export async function saveShapeAction(roomId: string, input: { corners: Point[]; cameraHeight: number; ceiling: number; doors: Door[] }): Promise<{ error?: string }> {
  const user = await requireUser();
  const parsed = shapeInput.safeParse(input);
  if (!parsed.success) return { error: "That shape couldn't be saved. A corner may be too far away: clear them and try again." };
  const r = await saveShape(user, roomId, parsed.data);
  if (!r.ok) return { error: r.error };
  revalidatePath(page(r.id));
  return {};
}

export async function deleteRoomAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  back(v.walkthroughId ?? "", await deleteRoom(user, v.roomId ?? ""));
}

export async function recogniseAction(_prev: FormState, form: FormData): Promise<FormState & { found?: number }> {
  const user = await requireUser();
  const v = formValues(form);
  const r = await recogniseRoom(user.agencyId, v.roomId ?? "");
  if (!r.ok) return { error: r.error };
  revalidatePath(page(v.walkthroughId ?? ""));
  return { found: r.found };
}

export async function saveItemAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const v = formValues(form);
  const r = await saveItem(user, v.walkthroughId ?? "", v);
  if (!r.ok) return failed(prev, v, r.error);
  revalidatePath(page(v.walkthroughId ?? ""));
  return { attempt: (prev.attempt ?? 0) + 1 };
}

export async function addCloseUpAction(walkthroughId: string, input: { roomId: string; photoId: string; name: string; condition: string }): Promise<{ error?: string }> {
  const user = await requireUser();
  const r = await saveItem(user, String(walkthroughId), { roomId: String(input.roomId), photoId: String(input.photoId), name: String(input.name), condition: String(input.condition) });
  return r.ok ? {} : { error: r.error };
}

export async function confirmItemsAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  back(v.walkthroughId ?? "", await confirmItems(user, v.walkthroughId ?? "", v.itemId || undefined), "#items");
}

export async function deleteItemAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  back(v.walkthroughId ?? "", await deleteItem(user, v.itemId ?? ""), "#items");
}

export interface PriceState extends FormState {
  saved?: boolean;
  choices?: { token: string; title: string; shop: string; pence: number; url: string }[];
}
/** Finds, checks or types an item's price, by which button was pressed. */
export async function priceAction(prev: PriceState, form: FormData): Promise<PriceState> {
  const user = await requireUser();
  const v = formValues(form);
  const itemId = v.itemId ?? "";
  const attempt = (prev.attempt ?? 0) + 1;
  let r: Did;
  if (v.do === "search") {
    const found = await searchPrices(v.query ?? "");
    if (!found.ok) return { ...failed(prev, v, found.error) };
    return { values: v, attempt, choices: found.prices.map((p) => ({ token: sealPrice(p, itemId), title: p.title, shop: p.shop, pence: p.pence, url: p.url })) };
  }
  if (v.do === "shop") {
    const found = await priceFromShop(v.address ?? "");
    if (!found.ok) return failed(prev, v, found.error);
    r = await setFoundPrice(user, itemId, found.price);
  } else if (v.do?.startsWith("choose:")) {
    const price = openPrice(v.do.slice(7), itemId);
    if (!price) return failed(prev, v, "Those prices are over an hour old. Search again.");
    r = await setFoundPrice(user, itemId, price);
  } else r = await setTypedPrice(user, itemId, { price: v.price ?? "", receipt: v.link ?? "" });
  if (!r.ok) return failed(prev, v, r.error);
  revalidatePath(page(r.id));
  return { attempt, saved: true };
}

export async function lockAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("walkthroughId") ?? "");
  back(id, await lockWalkthrough(user, id));
}

export async function shareAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("walkthroughId") ?? "");
  back(id, await shareTour(user, id, form.get("on") === "yes"), "#share");
}

export async function deleteWalkthroughAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("walkthroughId") ?? "");
  const r = await deleteWalkthrough(user, id);
  if (!r.ok) back(id, r);
  redirect("/walkthroughs");
}

export async function checkSealAction(_prev: { said?: string; ok?: boolean }, form: FormData): Promise<{ said?: string; ok?: boolean }> {
  const user = await requireUser();
  const r = await checkSeal(user.agencyId, String(form.get("walkthroughId") ?? ""));
  if (!r) return { said: "It isn't locked.", ok: false };
  if (r.ok) return { said: "Checked just now: nothing has changed since it was locked.", ok: true };
  return { ok: false, said: [r.photos ? `${r.photos === 1 ? "1 photo is" : `${r.photos} photos are`} missing or changed.` : "", r.records ? "" : "Its rooms, items or prices don't match what was locked."].filter(Boolean).join(" ") };
}
