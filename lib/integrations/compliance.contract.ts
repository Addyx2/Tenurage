import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { importCertificates } from "@/lib/compliance-import";
import { complianceItems } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";

// Expiry dates from a spreadsheet, against a real database: matched by address,
// never to another agency's property, and nothing doubled the second time.

let agencyId = "";
let otherId = "";
const stamp = Date.now();

before(async () => {
  const property = { market: "LET", postcode: "BS6 5QX", price: 1000, status: "LET" };
  agencyId = (await prisma.agency.create({ data: { name: "Contract", slug: `compliance-${stamp}`, properties: { create: [{ ...property, address: "1 Test Road, Bristol" }, { ...property, address: "2 Test Road, Bristol", market: "SALE" }] } } })).id;
  otherId = (await prisma.agency.create({ data: { name: "Other", slug: `compliance-other-${stamp}`, properties: { create: { ...property, address: "3 Test Road, Bristol" } } } })).id;
});
after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: [agencyId, otherId] } } });
  await prisma.$disconnect();
});

test("imports once, for this agency's properties to let", async () => {
  const csv = 'Address,Postcode,Gas safety expiry,EPC rating,EPC expiry\n"1 test road, bristol",bs65qx,01/01/2020,F,01/01/2099\n"2 Test Road, Bristol",BS6 5QX,01/01/2030,,\n"3 Test Road, Bristol",BS6 5QX,01/01/2030,,\n';
  const first = await importCertificates(agencyId, "u", csv);
  assert.ok(first.ok);
  assert.deepEqual([first.added, first.already, first.problems.map((p) => p.line)], [2, 0, [3, 4]]);
  const second = await importCertificates(agencyId, "u", csv);
  assert.ok(second.ok);
  assert.deepEqual([second.added, second.already], [0, 2]);

  const items = await complianceItems(agencyId);
  assert.equal(new Set(items.map((i) => i.property?.id)).size, 2); // the one to let, and the agency itself
  const state = Object.fromEntries(items.map((i) => [i.kind, i.status.state]));
  assert.deepEqual([state.gas, state.epc, state.electrical, state.cmp], ["overdue", "overdue", "missing", "missing"]);
  assert.equal(items[0]!.status.state, "overdue");
  assert.equal((await complianceItems(otherId)).find((i) => i.kind === "gas")!.status.state, "missing");
});
