import type { z } from "zod";

import type { AuditActor } from "@/lib/audit";

// What every Swarmp action is made of. The actions themselves are in
// lib/swarmp/actions, one file for each part of Tenurage, and lib/office.ts
// puts them together and runs them.

/** Who something is done for: a person in the office, or Swarmp by itself. */
export interface Actor extends AuditActor {
  firstName: string;
  lastName: string;
  /** ADMIN | NEGOTIATOR, or SWARMP when nobody signed in asked for it. */
  role: string;
}

export interface OfficeCtx {
  agencyId: string;
  user: Actor;
}

export interface Outcome {
  ok: boolean;
  /** What happened, or why it didn't, in words for the office. */
  message: string;
  /** The record it made or changed, and its page. */
  id?: string;
  href?: string;
}

export const done = (message: string, id?: string, href?: string): Outcome => ({ ok: true, message, ...(id ? { id } : {}), ...(href ? { href } : {}) });
export const refused = (message: string): Outcome => ({ ok: false, message });

export interface Change {
  description: string;
  input: { zod: z.ZodTypeAny; json: Record<string, unknown> };
  /** It writes its own audit line. */
  logged?: boolean;
  /** Only an admin may do it, as on its page. */
  admin?: boolean;
  /** The line shown for approval, or null if the ids don't exist. */
  describe: (input: Record<string, unknown>, ctx: OfficeCtx) => Promise<string | null>;
  run: (input: Record<string, unknown>, ctx: OfficeCtx) => Promise<Outcome>;
}

/** Turns what a save function gave back into an outcome. */
export const from = (r: Saved, message: string, href: (id: string) => string): Outcome => (r.ok ? done(message, r.id, href(r.id)) : refused(r.error));

/** "rent £1,200, starts 2027-01-05": the details someone is approving. */
export const details = (input: Record<string, unknown>, leaveOut: string[] = []): string =>
  Object.entries(input)
    .filter(([k, v]) => v !== undefined && v !== null && v !== "" && !k.endsWith("Id") && !leaveOut.includes(k))
    .map(([k, v]) => `${k.replace(/([A-Z])/g, " $1").toLowerCase()}: ${v === true ? "yes" : v === false ? "no" : String(v)}`)
    .join("; ");

/** What the save functions in lib give back: the record's id, or what's wrong with the details. */
export type Saved = { ok: true; id: string } | { ok: false; error: string };
export const wrong = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** An action's input as the forms' own checks read it: every value as text, blanks left out. */
export const asValues = (input: Record<string, unknown>): Record<string, string> => Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined && v !== null && v !== false).map(([k, v]) => [k, v === true ? "on" : String(v)]));

/** Lays the changed fields over what's saved, so an edit only has to name what changes. */
export const over = (saved: Record<string, string>, input: Record<string, unknown>): Record<string, string> => ({ ...saved, ...asValues(input) });
