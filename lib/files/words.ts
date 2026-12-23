import { inflateRawSync } from "node:zlib";

// The words in a Word, Excel or PowerPoint file, so an AI can read it. They're
// zips of XML; this takes the text and leaves the layout. Null if it can't.

const MOST = 20 * 1024 * 1024;

/** The files in a zip whose names match, unpacked. */
export function unzip(bytes: Uint8Array, wanted: RegExp, most = Infinity): Map<string, string> {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const found = new Map<string, string>();
  // The list of what's inside is at the end, before a comment of up to 64 KB.
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0) return found;
  let at = b.readUInt32LE(end + 16);
  let room = MOST;
  for (let i = b.readUInt16LE(end + 10); i > 0 && found.size < most && b.readUInt32LE(at) === 0x02014b50; i--) {
    const [method, size, nameLength, extra, comment, start] = [b.readUInt16LE(at + 10), b.readUInt32LE(at + 20), b.readUInt16LE(at + 28), b.readUInt16LE(at + 30), b.readUInt16LE(at + 32), b.readUInt32LE(at + 42)];
    const name = b.toString("utf8", at + 46, at + 46 + nameLength);
    if (wanted.test(name)) {
      const from = start + 30 + b.readUInt16LE(start + 26) + b.readUInt16LE(start + 28);
      const packed = b.subarray(from, from + size);
      const data = method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: room });
      room -= data.length;
      if (room <= 0) break;
      found.set(name, data.toString("utf8"));
    }
    at += 46 + nameLength + extra + comment;
  }
  return found;
}

const plain = (xml: string) => xml.replace(/<[^>]+>/g, "").replace(/&(lt|gt|quot|apos|#(\d+)|#x([0-9a-f]+));/gi, (_, n: string, d?: string, h?: string) => (d || h ? String.fromCodePoint(Math.min(parseInt(d ?? h!, d ? 10 : 16), 0x10ffff)) : { lt: "<", gt: ">", quot: '"', apos: "'" }[n.toLowerCase()]!)).replace(/&amp;/g, "&");
const inOrder = (files: Map<string, string>) => [...files].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));

function sheets(bytes: Uint8Array): string {
  const files = unzip(bytes, /^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/);
  const shared = [...(files.get("xl/sharedStrings.xml") ?? "").matchAll(/<si\b[^>]*>(.*?)<\/si>/gs)].map((m) => plain(m[1]!));
  files.delete("xl/sharedStrings.xml");
  return inOrder(files)
    .map(([, xml], i) => {
      const rows = [...xml.matchAll(/<row\b[^>]*>(.*?)<\/row>/gs)].map((row) =>
        [...row[1]!.matchAll(/<c\b([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)]
          .map(([, attrs, inside]) => {
            const v = /<v>(.*?)<\/v>/s.exec(inside ?? "")?.[1];
            return /\bt="s"/.test(attrs!) ? (shared[Number(v)] ?? "") : /\bt="inlineStr"/.test(attrs!) ? plain(inside ?? "") : plain(v ?? "");
          })
          .join("\t"),
      );
      return `Sheet ${i + 1}\n${rows.join("\n")}`;
    })
    .join("\n\n");
}

const lines = (xml: string) => plain(xml.replace(/<\/(w|a):p>|<w:br\/?>/g, "\n").replace(/<w:tab\/>/g, "\t"));

export function officeText(name: string, bytes: Uint8Array): string | null {
  try {
    const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
    const text =
      ext === "docx" ? lines(unzip(bytes, /^word\/document\.xml$/).get("word/document.xml") ?? "")
      : ext === "xlsx" ? sheets(bytes)
      : ext === "pptx" ? inOrder(unzip(bytes, /^ppt\/slides\/slide\d+\.xml$/)).map(([, xml], i) => `Slide ${i + 1}\n${lines(xml)}`).join("\n\n")
      : "";
    return text.trim() || null;
  } catch {
    return null;
  }
}
