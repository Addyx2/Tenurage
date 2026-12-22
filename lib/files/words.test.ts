import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";

import { officeText } from "./words";

/** A zip as Office writes one: each file packed, then the list of them at the end. */
function zip(files: Record<string, string>): Uint8Array {
  const body: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    body.push(local, Buffer.from(name), data);
    list.push(entry, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...body, ...list, end]);
}

test("a Word document reads as its paragraphs", () => {
  const doc = zip({ "word/document.xml": "<w:p><w:t>Rent &amp; bills</w:t></w:p><w:p><w:t>£1,450 &#8211; monthly</w:t></w:p>", "word/styles.xml": "<x>no</x>" });
  assert.equal(officeText("Terms.DOCX", doc), "Rent & bills\n£1,450 – monthly");
});

test("a spreadsheet reads as rows, with its shared words put back", () => {
  const book = zip({
    "xl/sharedStrings.xml": "<si><t>Tenant</t></si><si><t>Ana</t></si>",
    "xl/worksheets/sheet1.xml": '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Rent</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>1450</v></c></row>',
  });
  assert.equal(officeText("rents.xlsx", book), "Sheet 1\nTenant\tRent\nAna\t1450");
});

test("slides come in number order", () => {
  const slide = (t: string) => `<a:p><a:t>${t}</a:t></a:p>`;
  const deck = zip({ "ppt/slides/slide10.xml": slide("Last"), "ppt/slides/slide2.xml": slide("First") });
  assert.match(officeText("deck.pptx", deck)!, /First[\s\S]*Last/);
});

test("a broken or unknown file gives nothing, and doesn't throw", () => {
  assert.equal(officeText("x.docx", Buffer.from("not a zip")), null);
  assert.equal(officeText("x.docx", zip({ "word/document.xml": "<w:p><w:t>Hi</w:t></w:p>" }).subarray(20)), null);
  assert.equal(officeText("x.txt", zip({ a: "b" })), null);
});
