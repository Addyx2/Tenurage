"use client";

import { checkFile, fileSrc, type FileInfo, type FileSource } from "./types";

export type UploadResult = { ok: true; file: FileInfo } | { ok: false; error: string };

const FAILED = "The upload didn't go through. Check your connection and try again.";
const api = async (url: string, method: string, body?: unknown) => (await fetch(url, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) })).json();

const PART = 16 * 1024 * 1024;
const AT_ONCE = 3;

// The Blob library can report progress as it sends, but in Chrome that needs
// HTTP/2, which some offices' proxies and virus scanners don't pass on, and the
// upload then fails. So big files go in parts, and progress is parts done.
async function sendToBlob(file: Blob, { path, type, token }: { path: string; type: string; token: string }, onProgress?: (percent: number) => void, signal?: AbortSignal) {
  const { createMultipartUploader, put } = await import("@vercel/blob/client");
  const options = { access: "private" as const, token, contentType: type, abortSignal: signal };
  if (file.size <= PART) {
    await put(path, file, options);
    return;
  }
  const uploader = await createMultipartUploader(path, options);
  const count = Math.ceil(file.size / PART);
  const parts: { etag: string; partNumber: number }[] = [];
  let next = 1;
  const send = async () => {
    while (next <= count) {
      const n = next++;
      parts.push(await uploader.uploadPart(n, file.slice((n - 1) * PART, n * PART)));
      onProgress?.(Math.round((parts.length / count) * 100));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, send));
  await uploader.complete(parts.sort((a, b) => a.partNumber - b.partNumber));
}

/** Sends a file from the browser to Docs. It goes straight to storage, so it can be bigger than a request to Tenurage. */
export async function uploadFile(file: File, { source, propertyId, onProgress, signal }: { source: FileSource; propertyId?: string; onProgress?: (percent: number) => void; signal?: AbortSignal }): Promise<UploadResult> {
  const checked = checkFile(file);
  if ("error" in checked) return { ok: false, error: checked.error };
  const started = await api("/api/files", "POST", { name: file.name, type: file.type, size: file.size, source, propertyId }).catch(() => null);
  if (!started?.ok) return { ok: false, error: started?.error ?? FAILED };
  return sendFile(started, file, { onProgress, signal });
}

/** What startUpload answers: where to send a file, with leave to send it. There's no token in development, where files go to disk. */
export type Started = { id: string; path: string; type: string; token: string | null };

/** Sends the bytes of a file that has been started. `finish` is where to say it's all there. */
export async function sendFile({ id, path, type, token }: Started, file: Blob, { onProgress, signal, finish = fileSrc(id) }: { onProgress?: (percent: number) => void; signal?: AbortSignal; finish?: string } = {}): Promise<UploadResult> {
  try {
    if (token) {
      await sendToBlob(file, { path, type, token }, onProgress, signal);
    } else {
      const sent = await fetch(fileSrc(id), { method: "PUT", body: file, signal });
      if (!sent.ok) throw new Error(`The upload answered ${sent.status}`);
    }
    onProgress?.(100);
    const done: UploadResult = await api(finish, "POST");
    return done.ok ? done : { ok: false, error: done.error ?? FAILED };
  } catch (error) {
    void fetch(fileSrc(id), { method: "DELETE" }).catch(() => {});
    if (signal?.aborted) return { ok: false, error: "Upload cancelled." };
    console.error("upload:", error);
    return { ok: false, error: FAILED };
  }
}
