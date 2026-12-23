"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/auth";
import { costToMove, manage, useVoucher as putVoucher } from "@/lib/plans/billing";
import { choosePlan, paidByPayPal, payFor, setMeterLimit } from "@/lib/plans/change";
import { usePayPalVoucher as putPayPalVoucher } from "@/lib/plans/paypal";
import { isChoice, payPalEmail } from "@/lib/plans/plans";
import { wrong, type Saved } from "@/lib/swarmp/action";

const back = (r: Saved, saved: string): never => redirect(`/accounts/billing?${r.ok ? `saved=${saved}` : `error=${encodeURIComponent(r.error)}`}`);

/** Runs something that talks to Stripe, and says so plainly when it doesn't answer. */
async function tried<T>(work: Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await work;
  } catch (error) {
    console.error(JSON.stringify({ event: "stripe_failed", error: String(error).slice(0, 300) }));
    return wrong("Stripe, which takes our payments, isn't answering just now. Try again in a minute.");
  }
}

export async function choosePlanAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  const key = String(form.get("plan") ?? "");
  const when = Number(form.get("when")) || undefined;
  // Moving up is paid for there and then, so they see how much before it happens.
  if (!when && isChoice(key)) {
    const cost = await tried(costToMove(user.agencyId, key));
    if (cost && "error" in cost) back(cost, "");
    if (cost) redirect(`/accounts/billing/change?plan=${key}`);
  }
  const r = await tried(choosePlan(user, key, when));
  revalidatePath("/", "layout");
  if (r.ok && "url" in r && r.url) redirect(r.url);
  back(r, "plan");
}

export async function payAction(): Promise<void> {
  const r = await tried(payFor(await requireAdmin()));
  if (r.ok && r.url) redirect(r.url);
  back(r, "plan");
}

/** Stripe's pages for the card, invoices and cancelling. */
export async function manageAction(): Promise<void> {
  const r = await tried(manage(await requireAdmin()));
  if (r.ok) redirect(r.url);
  back(r, "");
}

export async function voucherAction(form: FormData): Promise<void> {
  if (payPalEmail()) {
    const v = await putPayPalVoucher(await requireAdmin(), String(form.get("code") ?? ""));
    redirect(`/accounts/billing/pay?plan=${encodeURIComponent(String(form.get("plan") ?? ""))}&${v.ok ? "saved=voucher" : `error=${encodeURIComponent(v.error)}`}`);
  }
  const r = await tried(putVoucher(await requireAdmin(), String(form.get("code") ?? "")));
  back(r.ok ? { ok: true, id: "" } : r, "voucher");
}

/** They've sent the money by PayPal, or their voucher covers it. */
export async function saidPaidAction(form: FormData): Promise<void> {
  const key = String(form.get("plan") ?? "");
  const r = await paidByPayPal(await requireAdmin(), key, Number(form.get("pence") || NaN));
  if (!r.ok) redirect(`/accounts/billing/pay?plan=${encodeURIComponent(key)}&error=${encodeURIComponent(r.error)}`);
  revalidatePath("/", "layout");
  redirect(`/accounts/billing?saved=${r.started ? "plan" : "sent"}`);
}

export async function setMeterLimitAction(form: FormData): Promise<void> {
  back(await setMeterLimit(await requireAdmin(), String(form.get("limit") ?? "")), "limit");
}
