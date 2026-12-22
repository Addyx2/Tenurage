import { createHash, randomBytes } from "node:crypto";

import type { WalkthroughSignOff } from "@prisma/client";

import { clientIp, recordAudit } from "@/lib/audit";
import type { Status } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { toE164 } from "@/lib/integrations/phone";
import { textPhone } from "@/lib/push/push";
import { absoluteUrl } from "@/lib/url";

import { eachTenant } from "./rules";
import { plain } from "./seal";
import type { Person } from "./store";

// The tenant's side of a move-in record. Each tenant gets a link of their own
// to a locked record: they look round it, say what isn't right, and sign by
// typing their name. What they signed is the record's own seal, so it can be
// shown later that both sides agreed to exactly this. A link shows that
// whoever had it signed; it doesn't check who they are.

type Saved = { ok: true; id: string } | { ok: false; error: string };
const no = (error: string) => ({ ok: false as const, error });
export interface Note {
  /** A room's name, or null for the whole home. */
  room: string | null;
  text: string;
}
export const MOST_TO_SIGN = 12;
export const signPath = (token: string) => `/sign/${token}`;

const about = { walkthrough: { select: { id: true, seal: true, status: true, property: { select: { address: true } } } } } as const;
const mine = (user: Person, id: string) => prisma.walkthroughSignOff.findFirst({ where: { id, agencyId: user.agencyId }, include: about });

/** Asks people to sign: whoever is named, or everyone on the tenancy when nobody is. */
export async function askToSign(user: Person, walkthroughId: string, v: { tenancyId?: string; name?: string; phone?: string }): Promise<Saved> {
  const w = await prisma.walkthrough.findFirst({ where: { id: walkthroughId, agencyId: user.agencyId }, include: { property: { select: { address: true } }, signOffs: { select: { name: true } } } });
  if (!w || w.kind !== "move_in") return no("Only a move-in check can be signed.");
  if (w.status !== "LOCKED") return no("Lock it first, so what they sign can't change afterwards.");
  const tenancy = v.tenancyId ? await prisma.tenancy.findFirst({ where: { id: v.tenancyId, agencyId: user.agencyId, propertyId: w.propertyId } }) : null;
  if (v.tenancyId && !tenancy) return no("That tenancy isn't at this property.");
  const typed = (v.name ?? "").trim().slice(0, 120);
  const names = (typed ? [typed] : tenancy ? eachTenant(tenancy.tenants) : []).filter((n) => !w.signOffs.some((s) => s.name.toLowerCase() === n.toLowerCase()));
  if (!names.length) return no(typed || tenancy ? "They've already been asked." : "Say who needs to sign.");
  if (w.signOffs.length + names.length > MOST_TO_SIGN) return no(`Up to ${MOST_TO_SIGN} people can sign one record.`);
  const phone = v.phone?.trim() ? toE164(v.phone) : null;
  if (v.phone?.trim() && !phone) return no("That phone number doesn't look right.");
  // A tenancy keeps one phone number, so it's only a safe guess when there's one tenant.
  const guess = tenancy && eachTenant(tenancy.tenants).length === 1 ? tenancy.phone : null;
  await prisma.walkthroughSignOff.createMany({ data: names.map((name) => ({ agencyId: user.agencyId, walkthroughId, tenancyId: tenancy?.id, name, phone: phone ?? guess, token: randomBytes(18).toString("base64url") })) });
  await recordAudit(user, { action: "walkthrough.ask_to_sign", summary: `Asked ${names.join(" and ")} to sign the move-in check of ${w.property.address}`, targetType: "walkthrough", targetId: walkthroughId });
  return { ok: true, id: walkthroughId };
}

/** Texts someone their link, through Swarmp Push. */
export async function textToSign(user: Person, id: string, phone: string): Promise<Saved> {
  const s = await mine(user, id);
  if (!s?.token || s.signedAt) return no("There's nothing left for them to sign.");
  const to = toE164(phone);
  if (!to) return no("That phone number doesn't look right.");
  const sent = await textPhone(user.agencyId, to, `Please look through the record of ${s.walkthrough.property.address} as you moved in, and sign it: ${await absoluteUrl(signPath(s.token))}`, { name: s.name, from: user });
  if (!sent.sent) return no(`The text didn't go: ${sent.reason ?? "something went wrong"}. You can copy the link instead.`);
  await prisma.walkthroughSignOff.update({ where: { id }, data: { phone: to, textedAt: new Date() } });
  return { ok: true, id: s.walkthroughId };
}

/** Takes back a request, or turns off the link of someone who has signed. A signature itself stays. */
export async function stopSigning(user: Person, id: string): Promise<Saved> {
  const s = await mine(user, id);
  if (!s) return no("That isn't there any more.");
  // Signed while the office was looking: then it's kept.
  const { count } = await prisma.walkthroughSignOff.deleteMany({ where: { id, signedAt: null } });
  if (!count) await prisma.walkthroughSignOff.update({ where: { id }, data: { token: null } });
  await recordAudit(user, { action: count ? "walkthrough.unask" : "walkthrough.sign_link_off", summary: `${count ? `Stopped asking ${s.name} to sign` : `Turned off ${s.name}'s link to`} the move-in check of ${s.walkthrough.property.address}`, targetType: "walkthrough", targetId: s.walkthroughId });
  return { ok: true, id: s.walkthroughId };
}

/** What someone with a link sees. */
export const toSign = (token: string) =>
  token.length < 20 ? null : prisma.walkthroughSignOff.findFirst({
    where: { token, walkthrough: { status: "LOCKED" } },
    include: { agency: { select: { name: true, phone: true } }, walkthrough: { include: { property: { select: { address: true } }, items: { orderBy: { createdAt: "asc" } }, rooms: { where: { doneAt: { not: null } }, orderBy: { position: "asc" }, include: { photos: { where: { matchedAt: { not: null } }, orderBy: { shot: "asc" } } } } } } },
  });

/** A SHA-256 of a signing: who, when, what they said, and the seal of what they saw. */
export const proofOf = (s: Pick<WalkthroughSignOff, "id" | "walkthroughId" | "name" | "signedName" | "signedAt" | "notes" | "ip" | "browser" | "seal">) =>
  createHash("sha256").update(`tenurage-sign-off-1\n${plain({ id: s.id, walkthroughId: s.walkthroughId, name: s.name, signedName: s.signedName, signedAt: s.signedAt, notes: s.notes, ip: s.ip, browser: s.browser, seal: s.seal })}`).digest("hex");

/** Whether a signing is as it was made, and of the record as it is now. */
export function holds(s: WalkthroughSignOff, seal: string | null, written?: string): boolean {
  return !!s.signedAt && !!s.proof && proofOf(s) === s.proof && s.seal === seal && (written === undefined || written === s.proof);
}

export async function signRecord(token: string, v: { signedName: string; notes: Note[]; browser: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const s = await toSign(token);
  if (!s) return no("This link has been turned off. Ask the agency for a new one.");
  if (s.signedAt) return no("You've already signed this.");
  const signedName = v.signedName.trim().replace(/\s+/g, " ").slice(0, 120);
  if (!/\p{L}.*\s.*\p{L}/u.test(signedName)) return no("Type your full name to sign.");
  const rooms = new Set(s.walkthrough.rooms.map((r) => r.name));
  const notes = v.notes.map((n) => ({ room: n.room && rooms.has(n.room) ? n.room : null, text: n.text.trim().slice(0, 2000) })).filter((n) => n.text);
  const signing = { signedName, notes, signedAt: new Date(), ip: await clientIp(), browser: v.browser.slice(0, 300), seal: s.walkthrough.seal };
  const proof = proofOf({ ...s, ...signing });
  const { count } = await prisma.walkthroughSignOff.updateMany({ where: { id: s.id, signedAt: null, token }, data: { ...signing, proof } });
  if (!count) return no("You've already signed this.");
  await recordAudit({ id: null, email: `${s.name} (tenant)`, agencyId: s.agencyId }, { action: "walkthrough.sign", summary: `${signedName} signed the move-in check of ${s.walkthrough.property.address}${notes.length ? `, with ${notes.length === 1 ? "a comment" : `${notes.length} comments`}` : ""}`, targetType: "walkthrough", targetId: s.walkthroughId, metadata: { signOffId: s.id, proof } });
  return { ok: true };
}

export interface Signer {
  name: string;
  signedAt: Date | null;
}
/** "Signed by both", "Owen Price hasn't signed", as Legals shows it. Null when nobody has been asked. */
export function signState(all: Signer[]): Status | null {
  if (!all.length) return null;
  const left = all.filter((s) => !s.signedAt);
  if (!left.length) return { state: "ok", label: all.length === 1 ? "Signed" : all.length === 2 ? "Both signed" : `All ${all.length} signed`, date: null };
  return { state: "soon", label: left.length === 1 ? `${left[0]!.name} hasn't signed` : `${left.length} haven't signed`, date: null };
}
