"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/auth";
import { choosePlan, setMeterLimit } from "@/lib/plans/change";
import type { Saved } from "@/lib/swarmp/action";

const back = (r: Saved, saved: string): never => redirect(`/accounts/billing?${r.ok ? `saved=${saved}` : `error=${encodeURIComponent(r.error)}`}`);

export async function choosePlanAction(form: FormData): Promise<void> {
  const r = await choosePlan(await requireAdmin(), String(form.get("plan") ?? ""));
  revalidatePath("/", "layout");
  back(r, "plan");
}

export async function setMeterLimitAction(form: FormData): Promise<void> {
  back(await setMeterLimit(await requireAdmin(), String(form.get("limit") ?? "")), "limit");
}
