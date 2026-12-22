import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";

import { pence, reportPdf, totalRow } from "./pdf";

test("money is read exactly, and anything else isn't money", () => {
  assert.deepEqual(["£1,384.61", "£65", "-£20.5", "£-3", "£0", "about £40", "40", "£4.999", ""].map(pence), [138461, 6500, -2050, -300, 0, null, null, null, null]);
});

test("a total only adds up columns that are all money", () => {
  assert.deepEqual(totalRow({ columns: ["Deduction", "Cost", "Room", "Claimed"], rows: [["Carpet", "£0.10", "Hall", "£0.20"], ["Oven", "", "Kitchen", "£65.10"], ["Paint", "£0.20", "Hall", "to follow"]] }), ["Total", "£0.30", "", ""]);
});

test("a report comes out as a PDF, with any name, a long table and a photo that can't be opened", async () => {
  const bytes = new Uint8Array(await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#789" } }).webp().toBuffer());
  const photos = [{ bytes, caption: "Start", note: "" }, { bytes: new Uint8Array([1, 2, 3]), caption: "End", note: "" }];
  const pdf = await reportPdf({ title: "Łukasz Żółć – report", agency: "A", made: "today", sections: [{ heading: "One", text: "Text\n- bullet", photos }, { heading: "Two", table: { columns: ["A", "B"], rows: Array.from({ length: 80 }, () => ["x", "£1"]), total: true } }] });
  const text = Buffer.from(pdf).toString("latin1");
  assert.ok(text.startsWith("%PDF-") && text.trimEnd().endsWith("%%EOF"));
  assert.ok((text.match(/\/Type \/Page\b/g) ?? []).length >= 3);
});
