"use client";

import { useState } from "react";

import type { FileInfo, FileSource } from "@/lib/files/types";
import { uploadFile } from "@/lib/files/upload";

/** Uploads files one after another, and says how it's going. */
export function useUpload(source: FileSource, propertyId?: string) {
  const [progress, setProgress] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  async function upload(files: File[]): Promise<FileInfo[]> {
    const saved: FileInfo[] = [];
    const failed: string[] = [];
    setErrors([]);
    for (const [i, file] of files.entries()) {
      const which = files.length > 1 ? ` ${i + 1} of ${files.length}` : "";
      setProgress(`Uploading${which}…`);
      const r = await uploadFile(file, { source, propertyId, onProgress: (p) => setProgress(`Uploading${which}, ${p}%`) });
      if (r.ok) saved.push(r.file);
      else failed.push(r.error);
    }
    setProgress(null);
    setErrors([...new Set(failed)]);
    return saved;
  }
  return { upload, progress, errors, clearErrors: () => setErrors([]) };
}
