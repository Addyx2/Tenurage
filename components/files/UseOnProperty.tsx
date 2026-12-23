"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { savePropertyMediaAction } from "@/app/(app)/properties/actions";
import { subtleButtonClass } from "@/components/ui";

/** Puts a photo or video that's already in Docs on its property. */
export function UseOnProperty({ propertyId, photos, videoUrl, src, kind }: { propertyId: string; photos: string[]; videoUrl: string | null; src: string; kind: "photo" | "video" }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  return (
    <div className="mt-3">
      <button
        type="button"
        disabled={saving}
        className={subtleButtonClass}
        onClick={() => startSaving(async () => {
          const r = await savePropertyMediaAction(propertyId, [...photos, ...(kind === "photo" ? [src] : [])].join("\n"), kind === "video" ? src : (videoUrl ?? ""));
          if (r.error) setError(r.error);
          else router.refresh();
        })}
      >
        {kind === "photo" ? "Add to the property's photos" : videoUrl ? "Use as the video tour instead" : "Use as the video tour"}
      </button>
      {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
    </div>
  );
}
