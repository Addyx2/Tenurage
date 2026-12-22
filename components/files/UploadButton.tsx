"use client";

import { Upload } from "lucide-react";
import { useRouter } from "next/navigation";

import { subtleButtonClass } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { FileInfo, FileSource } from "@/lib/files/types";

import { useUpload } from "./useUpload";

/** A button that picks files and uploads them to Docs. Without `onDone`, the page shows them once they're in. */
export function UploadButton({ label, accept, source, propertyId, multiple = false, className = subtleButtonClass, onDone }: { label: string; accept: string; source: FileSource; propertyId?: string; multiple?: boolean; className?: string; onDone?: (files: FileInfo[]) => void }) {
  const router = useRouter();
  const { upload, progress, errors } = useUpload(source, propertyId);
  return (
    <div className="min-w-0">
      <label className={cn(className, "w-fit cursor-pointer focus-within:ring-4 focus-within:ring-slate-900/10", progress && "pointer-events-none opacity-60")}>
        <Upload className="h-4 w-4" aria-hidden="true" />
        <span className="tabular" aria-live="polite">{progress ?? label}</span>
        <input
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={!!progress}
          className="sr-only"
          onChange={async (e) => {
            const picked = [...(e.target.files ?? [])];
            e.target.value = "";
            const saved = await upload(picked);
            if (!saved.length) return;
            if (onDone) onDone(saved);
            else router.refresh();
          }}
        />
      </label>
      {errors.map((error) => <p key={error} role="alert" className="mt-2 max-w-sm text-sm text-red-700">{error}</p>)}
    </div>
  );
}
