"use server";

import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth";
import { deleteEvent, saveEvent } from "@/lib/events";
import { londonDay } from "@/lib/time";

export interface FormState {
  error?: string;
  values?: Record<string, string>;
  attempt?: number;
}

/** Adds an appointment, or saves changes to one when the form has its id. */
export async function saveEventAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = Object.fromEntries([...form].map(([k, v]) => [k, String(v)]));
  const r = await saveEvent(user, values);
  if (!r.ok) return { error: r.error, values, attempt: (prev.attempt ?? 0) + 1 };
  redirect(`/calendar?day=${londonDay(r.event.startAt)}`);
}

export async function deleteEventAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const r = await deleteEvent(user, String(form.get("eventId") ?? ""));
  redirect(r.ok ? `/calendar?day=${londonDay(r.event.startAt)}` : "/calendar");
}
