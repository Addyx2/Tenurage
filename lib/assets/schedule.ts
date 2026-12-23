import { dayLabel } from "@/lib/compliance";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { readFile } from "@/lib/files/store";
import { poundsLabel } from "@/lib/pounds";
import { reportPdf, type ReportSection } from "@/lib/reports/pdf";
import { londonDay } from "@/lib/time";

import { isContents, OWNERS, sums, TDS_GUIDE, worthNow } from "./rules";
import { plainAsset, priceLabel } from "./store";

// Everything recorded at a property, as a PDF for a landlord, a valuer, an
// insurer or a deposit scheme.

const MOST_PHOTOS = 40;
const stamp = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

export async function schedulePdf(agencyId: string, propertyId: string): Promise<{ name: string; bytes: Uint8Array } | null> {
  const p = await prisma.property.findFirst({
    where: { id: propertyId, agencyId },
    include: { agency: { select: { name: true } }, cover: true, assets: { where: { status: "HERE" }, orderBy: [{ room: "asc" }, { name: "asc" }], include: { seen: { where: { photoId: { not: null } }, orderBy: { createdAt: "desc" }, take: 1, include: { photo: { select: { fileId: true, receivedAt: true } }, walkthrough: { select: { byName: true } } } } } } },
  });
  if (!p) return null;
  const today = londonDay();
  const all = p.assets.map(plainAsset);
  const contents = all.filter(isContents);
  const groups = [
    { heading: "Contents", list: contents },
    { heading: "Fixed to the building", list: all.filter((a) => a.belongsTo === "landlord" && a.fixed) },
    ...(["tenant", "agency"] as const).map((o) => ({ heading: `Belongs to: ${OWNERS[o].toLowerCase()}`, list: all.filter((a) => a.belongsTo === o) })),
  ];
  const s = sums(contents, today);
  const sections: ReportSection[] = [
    {
      heading: "In short",
      text: [
        `- Landlord's contents, to buy again new: ${poundsLabel(s.replace)}, of which Tenurage checked ${poundsLabel(s.checked)}${s.unpriced ? `. ${s.unpriced} ha${s.unpriced === 1 ? "s" : "ve"} no price, so the real figure is higher` : ""}`,
        `- Worth now: ${poundsLabel(s.worth)}${s.valued < contents.length ? `, for the ${s.valued} of ${contents.length} with a price, a date and an expected life` : ""}`,
        ...(p.cover ? [`- Insurance recorded: ${[p.cover.insurer, p.cover.policyNumber && `policy ${p.cover.policyNumber}`, p.cover.contentsPence !== null && `contents ${poundsLabel(p.cover.contentsPence)}`, p.cover.buildingsPence !== null && `buildings ${poundsLabel(p.cover.buildingsPence)}`, p.cover.renewsOn && `renews ${dayLabel(day(p.cover.renewsOn)!)}`].filter(Boolean).join(", ") || "no details"}`] : []),
        "",
        `Prices are for buying the same or similar new. Worth now is that price, less an equal part for each year of its expected life that has gone, as in ${TDS_GUIDE.label}. It's an estimate, not a professional valuation of the items or of the property.`,
      ].join("\n"),
    },
    ...groups.filter((g) => g.list.length).map((g): ReportSection => ({
      heading: g.heading,
      table: {
        columns: ["Item", "Room", "Bought", "Price from", "To replace", "Worth now"],
        widths: [28, 13, 14, 21, 12, 12],
        rows: g.list.map((a) => {
          const worth = worthNow(a, today);
          return [
            [`${a.quantity > 1 ? `${a.quantity} × ` : ""}${a.name}`, [a.brand, a.model].filter(Boolean).join(" "), a.serial && `Serial ${a.serial}`, a.condition].filter(Boolean).join("\n"),
            a.room || "-", a.boughtOn ? dayLabel(a.boughtOn) : "-",
            a.pricePence === null ? "-" : [priceLabel(a), a.priceShop && `${a.priceShop}, ${dayLabel(londonDay(a.priceCheckedAt!))}`].filter(Boolean).join("\n"),
            a.pricePence === null ? "" : poundsLabel(a.pricePence * a.quantity), worth.pence === null ? "" : poundsLabel(worth.pence),
          ];
        }),
        total: true,
      },
    })),
  ];
  const shown = p.assets.flatMap((a) => {
    const w = a.seen[0];
    const fileId = w?.photo?.fileId ?? a.photoFileId;
    return fileId ? [{ fileId, caption: `${a.name}${a.room ? `, ${a.room}` : ""}`, note: w?.photo ? `Taken with the live camera in Tenurage by ${w.walkthrough.byName}, received ${stamp.format(w.photo.receivedAt)}` : "Uploaded to Tenurage" }] : [];
  });
  const photos: NonNullable<ReportSection["photos"]> = [];
  for (let i = 0; i < Math.min(shown.length, MOST_PHOTOS); i += 6) {
    const got = await Promise.all(shown.slice(i, i + 6).map(async (x) => ({ ...x, file: await readFile(agencyId, x.fileId).catch(() => null) })));
    for (const g of got) if (g.file) photos.push({ bytes: g.file.bytes, caption: g.caption, note: g.note });
  }
  if (photos.length) sections.push({ heading: "Photos", text: shown.length > MOST_PHOTOS ? `The first ${MOST_PHOTOS} of ${shown.length}. The rest are in Tenurage.` : undefined, photos });
  const bytes = await reportPdf({ title: "Schedule of assets", about: `${p.address}, ${p.postcode}`, agency: p.agency.name, made: stamp.format(new Date()), sections });
  return { name: `Schedule of assets - ${p.address.split(",")[0]!.trim().replace(/[/\\]+/g, "-")}.pdf`, bytes };
}
