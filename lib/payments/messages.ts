import { day, toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { textingFrom } from "@/lib/demo/is";
import { spent } from "@/lib/plans/usage";
import { textPhone, type From } from "@/lib/push/push";
import { closeInbox, sendToInbox } from "@/lib/teamline/inbox";
import { addDays, londonDay, textingHours } from "@/lib/time";

import { landlordKey, landlordText, plan, teamKey, tenantKey, tenantText } from "./rules";
import { bankCheckedTo, rentRow, rentRows, settingsOf, unplaced, type RentRow } from "./store";

// Messages about late rent. Swarmp writes them; they wait for someone to
// approve them unless the agency has switched on sending by itself. They go
// through Swarmp Push, which keeps to STOP, and only between 8am and 8pm. A
// reply lands in Reception like any other text.
//
// Nothing goes out while messages are paused for a tenancy, or while there's
// money in that might be that tenant's.

const street = (address: string) => address.split(",")[0]!.trim();
const inboxKey = (tenancyId: string, about: string) => `rent:${tenancyId}:${about}`;

/** Tenancies that a payment nobody has matched might belong to. */
export async function mayHavePaid(agencyId: string, rows?: RentRow[]): Promise<Set<string>> {
  return new Set((await unplaced(agencyId, rows)).flatMap((p) => p.suggestions.map((s) => s.tenancyId)));
}

/** Brings the waiting messages into line with what's owed now: writes new ones, and drops any that no longer apply. */
export async function prepareMessages(agencyId: string, today = londonDay()): Promise<void> {
  const settings = await settingsOf(agencyId);
  if (!settings) return;
  // One that was being sent when the server stopped may have gone, so it isn't sent again.
  await prisma.rentMessage.updateMany({ where: { agencyId, status: "SENDING", sentAt: { lt: new Date(Date.now() - 10 * 60_000) } }, data: { status: "SENT", error: "It may not have gone. Check in Swarmp Push." } });
  const [rows, checkedTo, agency] = await Promise.all([rentRows(agencyId, today), bankCheckedTo(agencyId), prisma.agency.findUniqueOrThrow({ where: { id: agencyId }, select: { phone: true } })]);
  const maybe = await mayHavePaid(agencyId, rows);
  const wanted = new Set<string>();
  const want = async (tenancyId: string, key: string, m: { audience: string; landlordId?: string; name: string; phone: string | null; body: string }) => {
    wanted.add(`${tenancyId}|${key}`);
    const { count } = await prisma.rentMessage.updateMany({ where: { tenancyId, key, status: "READY" }, data: { body: m.body, name: m.name, phone: m.phone } });
    if (!count) await prisma.rentMessage.createMany({ data: [{ agencyId, tenancyId, key, ...m }], skipDuplicates: true });
  };
  for (const r of rows) {
    const t = r.tenancy;
    const at = street(t.property.address);
    const owners = (t.property.ownership?.owners ?? []).map((o) => o.landlord).filter((l) => !l.archivedAt);
    const calls = (l: (typeof owners)[number]) => (l.kind === "COMPANY" ? l.contact.split(" ")[0] || l.name : l.name.split(" ")[0]!);
    // A landlord who was told rent was late is told when it's in.
    const stillOwed = new Set(r.ledger.unpaid.map((c) => c.dueOn));
    for (const m of t.messages) {
      if (m.audience === "TEAM" && m.status === "SENT" && !stillOwed.has(m.key.slice(0, 10))) await closeInbox(agencyId, inboxKey(t.id, m.key.slice(0, 10)));
      const owner = owners.find((l) => l.id === m.landlordId);
      if (m.audience !== "LANDLORD" || m.status !== "SENT" || !m.key.endsWith(":late") || !owner) continue;
      const dueOn = m.key.slice(0, 10);
      if (!stillOwed.has(dueOn) && day(m.sentAt)! >= addDays(today, -60)) await want(t.id, landlordKey(dueOn, owner.id, "paid"), { audience: "LANDLORD", landlordId: owner.id, name: owner.name, phone: owner.phone, body: landlordText("paid", { name: calls(owner), street: at, dueOn }, 0) });
    }
    if (r.paused || maybe.has(t.id)) continue;
    const p = plan(r.ledger, checkedTo, today, settings, t.messages.map((m) => ({ key: m.key, status: m.status, createdOn: londonDay(m.sentAt ?? m.createdAt) })));
    if (!p) continue;
    if (p.tenant) await want(t.id, tenantKey(p.about, p.tenant), { audience: "TENANT", name: t.tenants, phone: t.phone, body: tenantText(p.tenant, { tenants: t.tenants, street: at, agencyPhone: agency.phone }, r.ledger) });
    if (p.landlord) for (const l of owners) await want(t.id, landlordKey(p.about, l.id, "late"), { audience: "LANDLORD", landlordId: l.id, name: l.name, phone: l.phone, body: landlordText("late", { name: calls(l), street: at, dueOn: p.about }, r.ledger.owedPence) });
    if (p.team) {
      // Once for each month's rent: the inbox would open it again otherwise.
      const { count } = await prisma.rentMessage.createMany({ data: [{ agencyId, tenancyId: t.id, key: teamKey(p.about), audience: "TEAM", name: "Teamline", body: "Asked someone to ring the tenant.", status: "SENT", sentBy: "Swarmp", sentAt: new Date() }], skipDuplicates: true });
      if (count) await sendToInbox(agencyId, { from: "swarmp", kind: "task", key: inboxKey(t.id, p.about), title: `Ring ${t.tenants} about their rent`.slice(0, 160), body: `${r.status.label} at ${at}. Swarmp has texted twice.`, href: `/payments/${t.id}` });
    }
  }
  const ready = await prisma.rentMessage.findMany({ where: { agencyId, status: "READY" }, select: { id: true, tenancyId: true, key: true } });
  const stale = ready.filter((m) => !wanted.has(`${m.tenancyId}|${m.key}`)).map((m) => m.id);
  if (stale.length) await prisma.rentMessage.deleteMany({ where: { id: { in: stale }, status: "READY" } });
}

export type SendResult = { ok: true } | { ok: false; reason: string };

/** Sends one waiting message. `by` is whoever approved it; none when Swarmp sends it itself. */
export async function sendRentMessage(agencyId: string, id: string, by?: From & { lastName: string }, body?: string): Promise<SendResult> {
  const m = await prisma.rentMessage.findFirst({ where: { id, agencyId } });
  if (!m || m.status !== "READY") return { ok: false, reason: "That message isn't waiting any more." };
  if ((await textingFrom(agencyId)) > new Date()) return { ok: false, reason: "Rent messages only go out between 8am and 8pm." };
  if (!m.phone) return { ok: false, reason: `There's no mobile number for ${m.name}.` };
  // It may have been paid, or paused, since it was written.
  const row = await rentRow(agencyId, m.tenancyId);
  const late = !m.key.endsWith(":paid");
  if (late && (!row || row.paused || !row.ledger.unpaid.some((c) => c.dueOn === m.key.slice(0, 10)))) {
    await prisma.rentMessage.deleteMany({ where: { id, status: "READY" } });
    return { ok: false, reason: row?.paused ? "Messages are paused for this tenancy." : "That rent has been paid, so it wasn't sent." };
  }
  if (late && (await mayHavePaid(agencyId)).has(m.tenancyId)) return { ok: false, reason: "A payment waiting to be matched might be theirs. Check that first." };
  const said = (body ?? m.body).trim();
  if (!said) return { ok: false, reason: "There's nothing to send." };
  const claimed = await prisma.rentMessage.updateMany({ where: { id, status: "READY" }, data: { status: "SENDING", sentAt: new Date(), body: said } });
  if (!claimed.count) return { ok: false, reason: "That message isn't waiting any more." };
  const sent = await textPhone(agencyId, m.phone, said, { name: m.name, from: by && { id: by.id, firstName: by.firstName } });
  await prisma.rentMessage.update({ where: { id }, data: sent.sent ? { status: "SENT", error: null, sentBy: by ? `${by.firstName} ${by.lastName}` : "Swarmp" } : { status: "READY", sentAt: null, error: sent.reason?.slice(0, 300) ?? "It didn't go" } });
  return sent.sent ? { ok: true } : { ok: false, reason: `${sent.reason ?? "It didn't go"}.` };
}

/** Sends what the agency has said Swarmp can send by itself. */
export async function sendAutomatic(agencyId: string): Promise<number> {
  const settings = await settingsOf(agencyId);
  const who = [...(settings?.autoTenants ? ["TENANT"] : []), ...(settings?.autoLandlords ? ["LANDLORD"] : [])];
  if (!who.length || !textingHours()) return 0;
  // They stay waiting, and go once there are credits again.
  if (await spent(agencyId)) return 0;
  // One that failed waits for a person, so nobody is tried again and again.
  const ready = await prisma.rentMessage.findMany({ where: { agencyId, status: "READY", audience: { in: who }, phone: { not: null }, error: null }, orderBy: { createdAt: "asc" }, take: 40 });
  let sent = 0;
  for (const m of ready) if ((await sendRentMessage(agencyId, m.id)).ok) sent++;
  return sent;
}

/** Stops messages about a tenancy's rent, until a day or until someone starts them again. */
export async function pauseMessages(agencyId: string, tenancyId: string, reason: string, until: string | null, byName: string): Promise<boolean> {
  if (!(await prisma.tenancy.count({ where: { id: tenancyId, agencyId } }))) return false;
  const data = { reason, until: toDate(until), byName };
  await prisma.rentPause.upsert({ where: { tenancyId }, create: { tenancyId, agencyId, ...data }, update: data });
  await prisma.rentMessage.deleteMany({ where: { tenancyId, status: "READY" } });
  return true;
}

/** Lets messages about a tenancy's rent go again. False when they weren't paused. */
export async function resumeMessages(agencyId: string, tenancyId: string): Promise<boolean> {
  const { count } = await prisma.rentPause.deleteMany({ where: { tenancyId, agencyId } });
  if (count) await prepareMessages(agencyId);
  return count > 0;
}
