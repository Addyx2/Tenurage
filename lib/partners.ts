import type { Partner } from "@prisma/client";
import { z } from "zod";

import { toE164 } from "@/lib/integrations/phone";

/** The kinds of outside people and firms an agency works with. */
export const PARTNER_KINDS = {
  contractor: { label: "Contractor", many: "Contractors" },
  solicitor: { label: "Solicitor", many: "Solicitors" },
  referencing: { label: "Referencing", many: "Referencing" },
  inventory: { label: "Inventory clerk", many: "Inventory clerks" },
  mortgage: { label: "Mortgage adviser", many: "Mortgage advisers" },
  photographer: { label: "Photographer", many: "Photographers" },
  other: { label: "Other", many: "Other" },
} as const;

export type PartnerKind = keyof typeof PARTNER_KINDS;
export const isPartnerKind = (k: string | undefined): k is PartnerKind => !!k && Object.hasOwn(PARTNER_KINDS, k);

/** What they do: the office's own words, or the kind. */
export const partnerTrade = (p: { kind: string; trade: string }) => p.trade || (isPartnerKind(p.kind) ? PARTNER_KINDS[p.kind].label : "Partner");

const email = z.string().email();

export type PartnerInput = Pick<Partner, "name" | "kind" | "trade" | "contact" | "phone" | "email" | "website" | "areas" | "notes">;

/** Checks the form. Phone numbers are kept the way Tenurage texts them, "+44…". */
export function readPartner(form: Record<string, string>): { data: PartnerInput } | { error: string } {
  const get = (k: string, max: number) => (form[k] ?? "").trim().slice(0, max);
  const name = get("name", 120);
  if (!name) return { error: "Enter their name." };
  const kind = get("kind", 30);
  if (!isPartnerKind(kind)) return { error: "Choose a type." };
  const typed = get("phone", 30);
  const phone = typed ? toE164(typed) : null;
  if (typed && !phone) return { error: "That phone number doesn't look right, e.g. 07700 900123" };
  const mail = get("email", 120).toLowerCase();
  if (mail && !email.safeParse(mail).success) return { error: "That email address doesn't look right." };
  const website = get("website", 300);
  if (website && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(website)) return { error: "The website must start with http:// or https://" };
  const areas = get("areas", 300).split(",").map((a) => a.trim()).filter(Boolean).slice(0, 30);
  return { data: { name, kind, trade: get("trade", 80), contact: get("contact", 120), phone, email: mail || null, website: website || null, areas, notes: get("notes", 2000) } };
}
