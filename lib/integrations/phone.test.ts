import assert from "node:assert/strict";
import { test } from "node:test";

import { ukNumber } from "./phone";

test("Swarmp Push rings ordinary UK numbers only", () => {
  for (const ok of ["07700 900123", "0117 900 0000", "020 7946 0000", "0300 123 4567", "0800 123 4567", "+44 (0)7700 900123"]) assert.ok(ukNumber(ok), ok);
  for (const no of ["0909 879 0000", "0871 234 5678", "0845 123 4567", "070 1234 5678", "076 1234 5678", "118 118", "999", "+1 202 555 0100", "", null]) assert.equal(ukNumber(no), null, String(no));
});
