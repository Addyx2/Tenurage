"use client";

import { checkFile, fileSrc, type FileInfo, type FileSource } from "./types";

export type UploadResult = { ok: true; file: FileInfo } | { ok: false; error: string };

const FAILED = "The upload didn't go through. Check your connection and try again.";
const api = async (url: string, method: string, body?: unknown) => (await fetch(url, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) })).json();

/** Sends a file from the browser to Docs. It goes straight to storage, so it can be bigger than a request to Tenurage. */
export async function uploadFile(file: File, { source, propertyId, onProgress, signal }: { source: FileSource; propertyId?: string; onProgress?: (percent: number) => void; signal?: AbortSignal }): Promise<UploadResult> {
  const checked = checkFile(file);
  if ("error" in checked) return { ok: false, error: checked.error };
  const started = await api("/api/files", "POST", { name: file.name, type: file.type, size: file.size, source, propertyId }).catch(() => null);
  if (!started?.ok) return { ok: false, error: started?.error ?? FAILED };
  return sendFile(started, file, { onProgress, signal });
}

/** What startUpload answers: where to send a file it has a place for. */
export type Started = { id: string; path: string; type: string; to: "blob" | "disk" };

/** Sends the bytes of a file that has been started. `finish` is where to say it's all there. */
export async function sendFile({ id, path, type, to }: Started, file: Blob, { onProgress, signal, finish = fileSrc(id) }: { onProgress?: (percent: number) => void; signal?: AbortSignal; finish?: string } = {}): Promise<UploadResult> {
  try {
    if (to === "blob") {
      const { upload } = await import("@vercel/blob/client");
      await upload(path, file, { access: "private", handleUploadUrl: "/api/files/upload", contentType: type, multipart: file.size > 50 * 1024 * 1024, abortSignal: signal, onUploadProgress: (p) => onProgress?.(Math.round(p.percentage)) });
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
