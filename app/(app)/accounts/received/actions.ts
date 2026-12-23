"use server";

import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";

import { requireUser } from "@/lib/auth";
import { confirmPayment, confirmsPayments, notReceived } from "@/lib/plans/paypal";

async function checker() {
  const user = await requireUser();
  if (!confirmsPayments(user)) notFound();
  return user;
}

export async function confirmAction(form: FormData): Promise<void> {
  await confirmPayment(String(form.get("payment") ?? ""), (await checker()).id);
  revalidatePath("/", "layout");
}

export async function notReceivedAction(form: FormData): Promise<void> {
  await checker();
  await notReceived(String(form.get("payment") ?? ""));
  revalidatePath("/accounts/received");
}
