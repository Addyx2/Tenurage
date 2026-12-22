"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { finishItem, passItem, reopenItem, takeItem } from "@/lib/teamline/handle";
import { markInboxRead, sendToInbox } from "@/lib/teamline/inbox";

const VIEWS = ["mine", "free", "all", "done"];

function back(form: FormData, error?: string): never {
  revalidatePath("/", "layout");
  const show = String(form.get("show") ?? "");
  const q = new URLSearchParams({ ...(VIEWS.includes(show) && show !== "mine" ? { show } : {}), ...(error ? { error } : {}) }).toString();
  redirect(`/teamline/inbox${q ? `?${q}` : ""}`);
}

export async function inboxAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("itemId") ?? "");
  const op = String(form.get("op") ?? "");
  if (op === "take") return back(form, (await takeItem(user, id)) ? undefined : "Someone else has already taken that.");
  if (op === "done") {
    if (!(await finishItem(user, id))) return back(form, "That's already been done.");
    await recordAudit(user, { action: "inbox.done", summary: "Marked something in the Teamline inbox done", targetType: "inbox", targetId: id });
    return back(form);
  }
  if (op === "reopen") return back(form, (await reopenItem(user, id)) ? undefined : "That's already open.");
  if (op === "pass") return back(form, (await passItem(user, id, String(form.get("toUserId") ?? "") || null)) ? undefined : "That couldn't be passed on. It may already be done.");
  back(form);
}

/** Something one person asks another to do. */
export async function addToInboxAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const title = String(form.get("title") ?? "").trim();
  if (!title) return back(form, "Say what needs doing.");
  const item = await sendToInbox(user.agencyId, { from: "office", kind: "task", title, body: String(form.get("body") ?? ""), urgent: form.get("urgent") === "on", userId: String(form.get("toUserId") ?? "") || null, sentById: user.id });
  back(form, item ? undefined : "Choose who it's for again.");
}

export async function inboxSeenAction(ids: string[]): Promise<void> {
  const user = await requireUser();
  if (!Array.isArray(ids)) return;
  await markInboxRead(user, ids.filter((i) => typeof i === "string"));
  revalidatePath("/", "layout");
}
