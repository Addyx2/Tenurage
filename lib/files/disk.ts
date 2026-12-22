import { mkdir, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

// Files on this computer, for development and tests: production uses Vercel Blob.

/** The folder, or null where files don't go on disk. Vercel's disk doesn't last, so never there. */
export function diskRoot(): string | null {
  if (process.env.VERCEL) return null;
  return process.env.FILES_DIR || (process.env.NODE_ENV === "production" ? null : ".files");
}

function at(path: string): string {
  const root = resolve(diskRoot()!);
  const full = resolve(join(root, path));
  if (!full.startsWith(root + sep)) throw new Error("A file's path must stay in its folder");
  return full;
}

export async function diskWrite(path: string, bytes: Uint8Array): Promise<void> {
  await mkdir(dirname(at(path)), { recursive: true });
  await writeFile(at(path), bytes);
}
export const diskRead = (path: string): Promise<Uint8Array | null> => readFile(at(path)).catch(() => null);
export const diskSize = (path: string): Promise<number | null> => stat(at(path)).then((s) => s.size, () => null);
export const diskDelete = (path: string): Promise<void> => rm(dirname(at(path)), { recursive: true, force: true });

/** Serves a file, in parts when asked: video players won't skip forward without it. */
export async function diskResponse(path: string, headers: Record<string, string>, range: string | null): Promise<Response> {
  const size = await diskSize(path);
  if (size === null) return new Response("Not found", { status: 404 });
  const asked = /^bytes=(\d+)-(\d*)$/.exec(range ?? "");
  const start = asked ? Number(asked[1]) : 0;
  const end = asked?.[2] ? Math.min(Number(asked[2]), size - 1) : size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  const file = await open(at(path));
  let next = start;
  const body = new ReadableStream<Uint8Array>({
    async pull(out) {
      const { bytesRead, buffer } = await file.read(Buffer.alloc(Math.min(256 * 1024, end - next + 1)), 0, undefined, next);
      next += bytesRead;
      if (bytesRead) out.enqueue(buffer.subarray(0, bytesRead));
      if (!bytesRead || next > end) {
        await file.close();
        out.close();
      }
    },
    cancel: () => file.close(),
  });
  return new Response(body, {
    status: asked ? 206 : 200,
    headers: { ...headers, "Accept-Ranges": "bytes", "Content-Length": String(end - start + 1), ...(asked ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}) },
  });
}
