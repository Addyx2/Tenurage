import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { calendarItems } from "@/lib/calendar";
import { prisma } from "@/lib/db";
import { londonTime } from "@/lib/time";

// The Calendar against a real database: every source lands on the right UK
// day, in order, and one agency never sees another's.

const ids: string[] = [];
const from = londonTime("2031-07-01")!;
const to = londonTime("2031-08-01")!;

before(async () => {
  for (const slug of ["calendar-a", "calendar-b"]) {
    await prisma.agency.deleteMany({ where: { slug } });
    const agency = await prisma.agency.create({ data: { name: slug, slug } });
    ids.push(agency.id);
    const property = await prisma.property.create({ data: { agencyId: agency.id, market: "LET", address: `1 ${slug} Road, Bristol`, postcode: "BS6 6AL", price: 1000 } });
    const partner = await prisma.partner.create({ data: { agencyId: agency.id, name: `${slug} Heating` } });
    await prisma.calendarEvent.createMany({
      data: [
        // Half past midnight in Bristol is still the day before in UTC.
        { agencyId: agency.id, title: "Late", startAt: londonTime("2031-07-01", "00:30")!, endAt: londonTime("2031-07-01", "01:00")! },
        { agencyId: agency.id, title: "Boiler", startAt: londonTime("2031-07-10", "09:00")!, endAt: londonTime("2031-07-10", "10:00")!, propertyId: property.id, partnerId: partner.id },
        { agencyId: agency.id, title: "Next month", startAt: to, endAt: londonTime("2031-08-01", "01:00")! },
      ],
    });
    await prisma.viewing.createMany({
      data: [
        { agencyId: agency.id, propertyId: property.id, status: "BOOKED", startAt: londonTime("2031-07-10", "08:00")!, endAt: londonTime("2031-07-10", "08:20")! },
        { agencyId: agency.id, propertyId: property.id, status: "OPEN", startAt: londonTime("2031-07-10", "08:20")!, endAt: londonTime("2031-07-10", "08:40")! },
      ],
    });
    await prisma.complianceRecord.create({ data: { agencyId: agency.id, propertyId: property.id, kind: "gas", issuedOn: new Date("2030-07-10T00:00:00Z"), expiresOn: new Date("2031-07-10T00:00:00Z") } });
  }
});

after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

test("everything dated, in order, for one agency only", async () => {
  const items = await calendarItems(ids[0]!, from, to);
  assert.deepEqual(items.map((i) => i.title), ["Late", "Gas safety due", "Viewing at 1 calendar-a Road", "Boiler"]);
  assert.equal(items.at(-1)!.detail, "1 calendar-a Road · calendar-a Heating");
  assert.equal(new Set(items.map((i) => i.key)).size, items.length);
});

test("deleting a partner keeps the appointment", async () => {
  await prisma.partner.deleteMany({ where: { agencyId: ids[0]! } });
  const boiler = (await calendarItems(ids[0]!, from, to)).find((i) => i.title === "Boiler");
  assert.equal(boiler?.detail, "1 calendar-a Road");
});
