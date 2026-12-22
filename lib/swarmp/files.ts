import type { Part } from "@/lib/ai";
import { readFile } from "@/lib/files/store";
import { KIND_LABEL, type FileInfo } from "@/lib/files/types";
import { officeText } from "@/lib/files/words";

// Files as an AI can take them. Pictures and PDFs go as they are, Word and
// Excel as their words, and anything else by name, so Swarmp can still put it
// where it belongs.

const MB = 1024 * 1024;
/** The most any of the AIs take in one picture, and in one go. */
const MOST = { picture: 5 * MB, file: 20 * MB, all: 20 * MB };

export const nameOfFile = (f: Pick<FileInfo, "id" | "name" | "kind">) => `[File "${f.name}", ${KIND_LABEL[f.kind].toLowerCase()}, fileId ${f.id}]`;

export async function openFiles(agencyId: string, files: FileInfo[]): Promise<Part[]> {
  const out: Part[] = [];
  let total = 0;
  for (const f of files) {
    const say = (note: string) => out.push({ type: "text", text: `${nameOfFile(f)}${note}` });
    if (f.kind === "video") {
      say(" (a video: you can't watch it, but you can put it on a property)");
      continue;
    }
    if (f.size > (f.kind === "photo" ? MOST.picture : MOST.file) || total + f.size > MOST.all) {
      say(" (too big for you to open)");
      continue;
    }
    const read = await readFile(agencyId, f.id).catch(() => null);
    if (!read) {
      say(" (it couldn't be opened)");
      continue;
    }
    total += f.size;
    const words = f.type.includes("officedocument") ? officeText(f.name, read.bytes) : null;
    if (words) say(`:\n\n${words.slice(0, 200_000)}`);
    else if (f.type.includes("officedocument") || f.type.startsWith("application/ms") || f.type.includes("ms-excel")) say(" (you can't read this kind of file: ask for a PDF)");
    else {
      say("");
      out.push({ type: "file", name: f.name, mediaType: f.type, data: read.bytes });
    }
  }
  return out;
}
