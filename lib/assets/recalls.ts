import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { sendToInbox } from "@/lib/teamline/inbox";

import type { Recall } from "./rules";

// Product recalls, from the Office for Product Safety and Standards on GOV.UK,
// which anyone can search for nothing. Only the make is sent. What comes back
// may be for another of its products, so a person always checks.
// https://docs.publishing.service.gov.uk/document-types/product_safety_alert_report_recall.html

const DAY = 86_400_000;
const AGAIN = 7 * DAY;
const site = () => process.env.GOVUK_URL || "https://www.gov.uk";

interface Notice extends Recall {
  text: string;
}
/** Every notice that mentions a make, or null when GOV.UK didn't answer. */
export async function noticesFor(brand: string): Promise<Notice[] | null> {
  const q = new URLSearchParams({ q: `"${brand.replaceAll('"', "")}"`, filter_content_store_document_type: "product_safety_alert_report_recall", count: "100", fields: "title,link,description,public_timestamp" });
  try {
    const r = await fetch(`${site()}/api/search.json?${q}`, { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`It answered ${r.status}`);
    const { results } = (await r.json()) as { results?: { title?: string; link?: string; description?: string; public_timestamp?: string }[] };
    if (!Array.isArray(results)) throw new Error("No results in the answer");
    return results.flatMap((x) => (x.title && x.link?.startsWith("/") ? [{ title: x.title, url: `https://www.gov.uk${x.link}`, on: (x.public_timestamp ?? "").slice(0, 10), text: `${x.title} ${x.description ?? ""}` }] : []));
  } catch (error) {
    console.warn("recalls:", String(error).slice(0, 200));
    return null;
  }
}

const plain = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
const tight = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const COMMON = new Set(["with", "from", "white", "black", "grey", "silver", "small", "large", "double", "single", "built", "integrated", "electric", "freestanding"]);
/** The notices that could be for this one: its make, and either its model or the kind of thing it is. */
export function mayBeFor(a: { name: string; brand: string; model: string }, notices: Notice[]): Recall[] {
  const brand = plain(a.brand);
  if (!brand.trim()) return [];
  const kinds = plain(a.name).trim().split(" ").filter((w) => w.length > 3 && !COMMON.has(w) && !brand.includes(` ${w} `));
  return notices
    .filter((n) => plain(n.text).includes(brand) && ((a.model.length > 3 && tight(n.text).includes(tight(a.model))) || kinds.some((w) => plain(n.text).includes(` ${w}`))))
    .map(({ title, url, on }) => ({ title, url, on }));
}

type Checked = { id: string; agencyId: string; propertyId: string; name: string; brand: string; model: string; recalls: Prisma.JsonValue; property: { address: string } };
const wanted = { id: true, agencyId: true, propertyId: true, name: true, brand: true, model: true, recalls: true, property: { select: { address: true } } } as const;

async function record(a: Checked, notices: Notice[]): Promise<number> {
  const known = a.recalls as unknown as Recall[];
  const found = mayBeFor(a, notices).filter((r) => !known.some((k) => k.url === r.url));
  // A new make or model drops the ones that no longer fit. One somebody has looked at stays.
  const kept = known.filter((k) => k.cleared || mayBeFor(a, notices).some((r) => r.url === k.url));
  const recalls = [...kept, ...found];
  await prisma.asset.update({ where: { id: a.id }, data: { recalls: recalls as unknown as Prisma.InputJsonValue, recallOpen: recalls.some((r) => !r.cleared), recallsAt: new Date() } });
  if (found.length) {
    await prisma.assetNote.create({ data: { assetId: a.id, byName: "Swarmp", body: `GOV.UK has ${found.length === 1 ? "a safety notice" : `${found.length} safety notices`} that may be for this: ${found.map((r) => r.title).join("; ")}`.slice(0, 2000) } });
    await sendToInbox(a.agencyId, { from: "swarmp", kind: "task", title: `Check a recall: ${a.name} at ${a.property.address.split(",")[0]}`, body: found[0]!.title.slice(0, 500), href: `/properties/${a.propertyId}/assets/${a.id}#recalls`, urgent: true, key: `recall:${a.id}` });
  }
  return found.length;
}

/** Checks one asset now. How many new notices may be for it, or null when it couldn't be checked. */
export async function checkRecalls(agencyId: string, assetId: string): Promise<number | null> {
  const a = await prisma.asset.findFirst({ where: { id: assetId, agencyId, status: "HERE", brand: { not: "" } }, select: wanted });
  const notices = a && (await noticesFor(a.brand));
  return a && notices ? record(a, notices) : null;
}

/** Goes through assets nobody has checked for a week, a make at a time. */
export async function tickRecalls(now = new Date(), makes = 40, carryOn = () => true): Promise<void> {
  const due = { status: "HERE", brand: { not: "" }, OR: [{ recallsAt: null }, { recallsAt: { lt: new Date(now.getTime() - AGAIN) } }] };
  const brands = await prisma.asset.findMany({ where: due, distinct: ["brand"], orderBy: { recallsAt: { sort: "asc", nulls: "first" } }, select: { brand: true }, take: makes });
  let failed = 0;
  for (const { brand } of brands) {
    if (!carryOn()) return;
    const notices = await noticesFor(brand);
    if (!notices) {
      // One it can't answer shouldn't hold up the rest, but if it's down there's no use asking.
      if (++failed >= 3) return;
      continue;
    }
    for (const a of await prisma.asset.findMany({ where: { ...due, brand }, select: wanted, take: 500 })) await record(a, notices);
  }
}
