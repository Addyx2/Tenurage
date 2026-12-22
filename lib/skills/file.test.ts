import assert from "node:assert/strict";
import { test } from "node:test";

import { skillFromFile, skillFromText } from "./file";
import { SKILL_LIMITS } from "./ready-made";

const bytes = (s: string) => new TextEncoder().encode(s);

/** A zip with nothing packed down, which is all a reader needs. */
function zip(files: Record<string, string>): Uint8Array {
  const [parts, list]: Buffer[][] = [[], []];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const [n, d] = [Buffer.from(name), Buffer.from(text)];
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(n.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt32LE(d.length, 20);
    entry.writeUInt32LE(d.length, 24);
    entry.writeUInt16LE(n.length, 28);
    entry.writeUInt32LE(at, 42);
    parts!.push(local, n, d);
    list!.push(entry, n);
    at += 30 + n.length + d.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(list!.length / 2, 10);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts!, ...list!, end]));
}

test("a skill made for another AI keeps its name, when to use it and its steps", () => {
  const md = '---\r\nname: chase-a-reference\r\ndescription: >\r\n  Chases an employer\r\n  for a reference.\r\nlicense: MIT\r\n---\r\n\r\n# Chase a reference\r\n\r\n1. Find them.\r\n2. Write.';
  assert.deepEqual(skillFromFile("SKILL.md", bytes(md)), { name: "Chase a reference", about: "Chases an employer for a reference.", steps: "1. Find them.\n2. Write." });
  assert.equal(skillFromText('---\nname: "Key day"\ndescription: \'Keys: who has them\'\n---\nDo it.', "x.md").about, "Keys: who has them");
});

test("plain notes take their name from the heading or the file", () => {
  assert.equal(skillFromText("# Moving day\nBring keys.", "a.md").name, "Moving day");
  assert.deepEqual(skillFromText("Bring keys.", "moving_day.txt"), { name: "Moving day", about: "", steps: "Bring keys." });
});

test("a zipped skill is loaded, and says when other files were left out", () => {
  const md = "---\nname: a\ndescription: b\n---\nSteps.";
  const alone = skillFromFile("a.skill", zip({ "a/SKILL.md": md }));
  assert.ok("steps" in alone && alone.steps === "Steps." && !alone.note);
  const more = skillFromFile("a.zip", zip({ "a/SKILL.md": md, "a/run.py": "print()" }));
  assert.ok("note" in more && /left out/.test(more.note!));
  assert.ok("error" in skillFromFile("a.zip", zip({ "readme.txt": "x" })));
  assert.ok("error" in skillFromFile("a.zip", zip({ "a/SKILL.md": md, "b/SKILL.md": md })));
});

test("what can't be a skill is refused, and a long one says so", () => {
  for (const [name, b] of [["a.pdf", bytes("x")], ["a.txt", bytes("  ")], ["a.txt", new Uint8Array([0xff, 0xfe, 0x00])], ["a.zip", bytes("not a zip")], ["a.docx", bytes("no")], ["a.md", bytes("---\nname: a\n---\n")]] as const) assert.ok("error" in skillFromFile(name, b), name);
  const long = skillFromFile("a.txt", bytes("word ".repeat(SKILL_LIMITS.steps)));
  assert.ok("note" in long && /shorten/.test(long.note!));
});
