import assert from "node:assert/strict";
import { test } from "node:test";

import { parsePhotoUrls, parseVideoUrl } from "@/lib/media";

import { checkFile, fileHref, fileSrc, isFileHref } from "./types";

const id = "0123456789abcdef0123456789abcdef";

test("takes the files agencies keep, by the name's ending", () => {
  assert.deepEqual(checkFile({ name: "Gas Safety.PDF", type: "", size: 10 }), { name: "Gas Safety.PDF", type: "application/pdf", kind: "pdf" });
  assert.deepEqual(checkFile({ name: "C:\\tours\\ashley.mov", type: "", size: 10 }), { name: "ashley.mov", type: "video/quicktime", kind: "video" });
  // Swarmp may name a file without an ending.
  assert.deepEqual(checkFile({ name: "Rent letter", type: "text/plain", size: 10 }), { name: "Rent letter.txt", type: "text/plain", kind: "document" });
});

test("turns away what it can't keep, and says why", () => {
  const bad: [string, string, number, RegExp][] = [
    ["page.html", "text/html", 10, /can't keep/],
    ["logo.svg", "image/svg+xml", 10, /can't keep/],
    ["photo.jpg.exe", "image/jpeg-ish", 10, /can't keep/],
    ["IMG_1.heic", "", 10, /JPEG/],
    ["empty.pdf", "", 0, /empty/],
    ["big.pdf", "", 51 * 1024 * 1024, /50 MB/],
    ["long.mp4", "", 501 * 1024 * 1024, /500 MB/],
  ];
  for (const [name, type, size, reason] of bad) {
    const r = checkFile({ name, type, size });
    assert.ok("error" in r && reason.test(r.error), name);
  }
});

test("property photos and tours can be files from Docs", () => {
  assert.deepEqual(parsePhotoUrls(`${fileSrc(id)}\nhttps://x.example/a.jpg`), { photos: [fileSrc(id), "https://x.example/a.jpg"] });
  assert.deepEqual(parseVideoUrl(fileSrc(id)), { videoUrl: fileSrc(id) });
  assert.ok("error" in parsePhotoUrls("/api/files/../../secret"));
  assert.ok(isFileHref(fileHref(id)) && !isFileHref("/docs/files/../x") && !isFileHref("//evil.example/docs/files/abcdefghijk"));
});
