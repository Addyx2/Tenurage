"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireAdmin, requireUser } from "@/lib/auth";
import { dayLabel, isDay } from "@/lib/compliance";
import { toDate } from "@/lib/compliance-store";
import { decodeCsv } from "@/lib/csv";
import { prisma } from "@/lib/db";
import { formValues } from "@/lib/form-state";
import { addStatement, confirmBank, followAccount, linkBank, readBanks, refreshPayments, unlinkBank } from "@/lib/payments/bank";
import { pauseMessages, prepareMessages, sendRentMessage } from "@/lib/payments/messages";
import { settingsOf } from "@/lib/payments/store";
import { poundsLabel, toPence } from "@/lib/pounds";
import { londonDay } from "@/lib/time";

function back(path: string, said: { ok?: string; error?: string } = {}): never {
  revalidatePath("/payments", "layout");
  const q = new URLSearchParams(Object.entries(said).filter((e): e is [string, string] => !!e[1]));
  redirect(q.size ? `${path}${path.includes("?") ? "&" : "?"}${q}` : path);
}
const name = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`;
const tenancyOf = (agencyId: string, id: string | undefined) => prisma.tenancy.findFirst({ where: { id: id ?? "", agencyId }, select: { id: true, tenants: true } });

/** Turns Payments on: rent due from this day is tracked. */
export async function startTrackingAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  const { from = "" } = formValues(form);
  const today = londonDay();
  if (!isDay(from) || from > today || from < `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`.replace("-02-29", "-02-28")) back("/payments", { error: "Choose a day in the last year." });
  await prisma.paymentSettings.createMany({ data: [{ agencyId: user.agencyId, trackFrom: toDate(from)! }], skipDuplicates: true });
  await recordAudit(user, { action: "payments.start", summary: `Started tracking rent from ${dayLabel(from)}` });
  await refreshPayments(user.agencyId);
  back("/payments/banks", { ok: "Rent is being tracked. Now add the account it's paid into." });
}

export async function saveSettingsAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  const v = formValues(form);
  const [firstDays, secondDays] = [Number(v.firstDays), Number(v.secondDays)];
  if (![firstDays, secondDays].every(Number.isInteger) || firstDays < 1 || firstDays > 14 || secondDays <= firstDays || secondDays > 28) back("/payments/banks", { error: "The first message goes 1 to 14 days after rent is due, and the second later than that, up to 28." });
  const data = { firstDays, secondDays, autoTenants: v.autoTenants === "on", autoLandlords: v.autoLandlords === "on" };
  await prisma.paymentSettings.updateMany({ where: { agencyId: user.agencyId }, data });
  const who = [data.autoTenants && "tenants", data.autoLandlords && "landlords"].filter(Boolean).join(" and ");
  await recordAudit(user, { action: "payments.settings", summary: who ? `Swarmp sends late-rent messages to ${who} by itself` : "Late-rent messages wait for approval" });
  await prepareMessages(user.agencyId);
  back("/payments/banks", { ok: "Saved." });
}

export async function linkBankAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  if (!(await settingsOf(user.agencyId))) back("/payments");
  const r = await linkBank(user.agencyId, user.id, formValues(form).bankId ?? "");
  if (!r.ok) back("/payments/banks", { error: r.error });
  redirect(r.url);
}

export async function followAccountsAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  const v = formValues(form);
  for (const [key, choice] of Object.entries(v)) {
    if (key.startsWith("account-")) await followAccount(user.agencyId, key.slice(8), choice !== "no", choice.startsWith("same-") ? choice.slice(5) : undefined);
  }
  await recordAudit(user, { action: "payments.accounts", summary: "Chose which bank accounts rent comes into" });
  const problems = await readBanks(user.agencyId);
  back("/payments/banks", problems.length ? { error: problems.join(" ") } : { ok: "Saved, and the bank has been read." });
}

export async function readBanksAction(): Promise<void> {
  const user = await requireUser();
  const problems = await readBanks(user.agencyId);
  back("/payments/banks", problems.length ? { error: problems.join(" ") } : { ok: "The bank has been read." });
}

export async function confirmBankAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  const r = await confirmBank(user.agencyId, formValues(form).linkId ?? "");
  if (r.ok) await recordAudit(user, { action: "bank.confirm", summary: "Kept a bank link for another 90 days" });
  back("/payments/banks", r.ok ? { ok: "The bank stays linked." } : { error: r.error });
}

export async function unlinkBankAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  const r = await unlinkBank(user.agencyId, formValues(form).linkId ?? "");
  if (r.ok) await recordAudit(user, { action: "bank.unlink", summary: `Unlinked ${r.bankName}` });
  back("/payments/banks", r.ok ? { ok: `${r.bankName} is unlinked. Payments already read stay.` } : { error: r.error });
}

export type StatementState = { error?: string; ok?: string };

export async function uploadStatementAction(_prev: StatementState, form: FormData): Promise<StatementState> {
  const user = await requireUser();
  const v = formValues(form);
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose a file first." };
  const bytes = await file.arrayBuffer();
  const head = new Uint8Array(bytes.slice(0, 4));
  if ((head[0] === 0x50 && head[1] === 0x4b) || (head[0] === 0xd0 && head[1] === 0xcf) || String.fromCharCode(...head) === "%PDF") return { error: "That isn't a CSV file. At your bank, choose CSV or Excel CSV when you download the statement." };
  const [from, to] = [v.from ?? "", v.to ?? ""];
  if (!isDay(from) || !isDay(to)) return { error: "Enter the first and last day the statement covers." };
  const r = await addStatement(user.agencyId, decodeCsv(bytes), { from, to }, v.accountId ? { accountId: v.accountId } : { name: v.name ?? "" });
  if (!r.ok) return { error: r.error };
  await recordAudit(user, { action: "payments.statement", summary: `Added a statement: ${r.added} payments in` });
  revalidatePath("/payments", "layout");
  const payments = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "payment" : "payments"}`;
  return { ok: `${payments(r.added)} added, ${r.matched.toLocaleString("en-GB")} matched by Swarmp.${r.already ? ` ${payments(r.already)} already here.` : ""}${r.skipped ? ` ${r.skipped} ${r.skipped === 1 ? "line" : "lines"} couldn't be read, so check nothing is missing.` : ""}` };
}

/** Says whose a payment is, that it isn't rent, or takes either back. */
export async function placePaymentAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const to = v.to ?? "";
  const path = v.from === "tenancy" && v.tenancyId ? `/payments/${v.tenancyId}` : "/payments/match";
  const payment = await prisma.bankPayment.findFirst({ where: { id: v.paymentId ?? "", agencyId: user.agencyId } });
  if (!payment) back(path, { error: "That payment isn't there any more." });
  const tenancy = to && to !== "ignore" && to !== "undo" ? await tenancyOf(user.agencyId, to) : null;
  if (!tenancy && to !== "ignore" && to !== "undo") back(path, { error: "Choose whose payment it is." });
  // One recorded by hand has nowhere to go back to.
  if (to === "undo" && !payment.accountId) await prisma.bankPayment.delete({ where: { id: payment.id } });
  else await prisma.bankPayment.update({ where: { id: payment.id }, data: { status: tenancy ? "MATCHED" : to === "ignore" ? "IGNORED" : "NEW", tenancyId: tenancy?.id ?? null, matchedBy: name(user) } });
  const amount = poundsLabel(payment.amountPence);
  await recordAudit(user, { action: "payments.match", summary: tenancy ? `Matched ${amount} to ${tenancy.tenants}` : to === "ignore" ? `Marked ${amount} as not rent` : `Took back a match of ${amount}`, targetType: "bankPayment", targetId: payment.id });
  await refreshPayments(user.agencyId);
  back(path);
}

/** Cash, or anything else that didn't come through an account Tenurage reads. */
export async function recordPaymentAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const t = await tenancyOf(user.agencyId, v.tenancyId);
  if (!t) back("/payments", { error: "That tenancy isn't there any more." });
  const path = `/payments/${t.id}`;
  const amountPence = toPence(v.amount ?? "");
  if (!amountPence) back(path, { error: "Enter how much was paid, such as 1,250 or 1250.50." });
  if (!isDay(v.on ?? "") || v.on! > londonDay()) back(path, { error: "Enter the day it was paid, today or earlier." });
  await prisma.bankPayment.create({ data: { agencyId: user.agencyId, tenancyId: t.id, key: `hand|${crypto.randomUUID()}`, receivedOn: toDate(v.on!)!, amountPence, payer: t.tenants.slice(0, 200), reference: (v.note ?? "").slice(0, 300), status: "MATCHED", matchedBy: name(user) } });
  await recordAudit(user, { action: "payments.record", summary: `Recorded ${poundsLabel(amountPence)} from ${t.tenants}`, targetType: "tenancy", targetId: t.id });
  await prepareMessages(user.agencyId);
  back(path, { ok: "Payment recorded." });
}

/** Something else they owe, such as arrears from before Tenurage. */
export async function addChargeAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const t = await tenancyOf(user.agencyId, v.tenancyId);
  if (!t) back("/payments", { error: "That tenancy isn't there any more." });
  const path = `/payments/${t.id}`;
  const amountPence = toPence(v.amount ?? "");
  if (!amountPence) back(path, { error: "Enter the amount, such as 1,250 or 1250.50." });
  if (!isDay(v.on ?? "") || v.on! < "2000-01-01") back(path, { error: "Enter the day it was due." });
  if (!v.label) back(path, { error: "Say what it's for." });
  await prisma.rentCharge.create({ data: { agencyId: user.agencyId, tenancyId: t.id, key: crypto.randomUUID(), kind: "OTHER", label: v.label!.slice(0, 80), dueOn: toDate(v.on!)!, amountPence } });
  await recordAudit(user, { action: "payments.charge", summary: `Added ${poundsLabel(amountPence)} to what ${t.tenants} owes: ${v.label!.slice(0, 80)}`, targetType: "tenancy", targetId: t.id });
  await prepareMessages(user.agencyId);
  back(path, { ok: "Added." });
}

/** Changes what one month came to, for a part month or a discount. 0 lets them off; anything that isn't rent is then removed. */
export async function changeChargeAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const charge = await prisma.rentCharge.findFirst({ where: { id: v.chargeId ?? "", agencyId: user.agencyId } });
  if (!charge) back("/payments", { error: "That isn't there any more." });
  const path = `/payments/${charge.tenancyId}`;
  const amountPence = toPence(v.amount ?? "");
  if (amountPence === null) back(path, { error: "Enter the amount, or 0 for nothing due." });
  if (!amountPence && charge.kind !== "RENT") await prisma.rentCharge.delete({ where: { id: charge.id } });
  else await prisma.rentCharge.update({ where: { id: charge.id }, data: { amountPence } });
  await recordAudit(user, { action: "payments.charge", summary: `Changed ${charge.label.toLowerCase()} due ${dayLabel(charge.dueOn.toISOString().slice(0, 10))} from ${poundsLabel(charge.amountPence)} to ${poundsLabel(amountPence)}`, targetType: "tenancy", targetId: charge.tenancyId });
  await prepareMessages(user.agencyId);
  back(path, { ok: "Changed." });
}

export async function sendMessageAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const path = v.from === "tenancy" && v.tenancyId ? `/payments/${v.tenancyId}` : "/payments";
  const m = await prisma.rentMessage.findFirst({ where: { id: v.messageId ?? "", agencyId: user.agencyId } });
  if (!m) back(path, { error: "That message isn't waiting any more." });
  if (v.do === "skip") {
    await prisma.rentMessage.updateMany({ where: { id: m.id, status: "READY" }, data: { status: "SKIPPED", sentAt: new Date(), sentBy: name(user) } });
    await recordAudit(user, { action: "payments.skip", summary: `Didn't send a late-rent message to ${m.name}`, targetType: "tenancy", targetId: m.tenancyId });
    back(path);
  }
  const r = await sendRentMessage(user.agencyId, m.id, user, (v.body ?? "").slice(0, 500));
  if (r.ok) await recordAudit(user, { action: "payments.message", summary: `Texted ${m.name} about rent`, targetType: "tenancy", targetId: m.tenancyId });
  back(path, r.ok ? { ok: `Sent to ${m.name}.` } : { error: r.reason });
}

export async function pauseAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const path = `/payments/${v.tenancyId}`;
  if (v.do === "resume") {
    await prisma.rentPause.deleteMany({ where: { tenancyId: v.tenancyId ?? "", agencyId: user.agencyId } });
    await prepareMessages(user.agencyId);
    await recordAudit(user, { action: "payments.resume", summary: "Started late-rent messages again", targetType: "tenancy", targetId: v.tenancyId });
    back(path, { ok: "Messages can go again." });
  }
  if (!v.reason) back(path, { error: "Say why they're paused." });
  if (v.until && (!isDay(v.until) || v.until < londonDay())) back(path, { error: "The last day has to be today or later." });
  if (!(await pauseMessages(user.agencyId, v.tenancyId ?? "", v.reason!.slice(0, 200), v.until || null, name(user)))) back("/payments");
  await recordAudit(user, { action: "payments.pause", summary: "Paused late-rent messages", targetType: "tenancy", targetId: v.tenancyId });
  back(path, { ok: "Messages are paused." });
}
