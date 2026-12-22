import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// React reads form.id when a named button submits a form. An input called "id"
// takes its place, and the button's value never reaches the server: Approve
// arrived as Decline. Call it recordId instead.
test('no form field is called "id"', () => {
  const files = ["app", "components"].flatMap((dir) => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx")).map((f) => join(dir, f)));
  assert.ok(files.length > 20);
  assert.deepEqual(files.filter((f) => /\bname=(\{\s*)?["'`]id["'`]/.test(readFileSync(f, "utf8"))), []);
});
