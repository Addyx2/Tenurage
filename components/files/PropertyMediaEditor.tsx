"use client";

import { useState, useTransition } from "react";

import { savePropertyMediaAction } from "@/app/(app)/properties/actions";
import { inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { ACCEPT_PHOTOS, ACCEPT_VIDEO, fileSrc } from "@/lib/files/types";

import { UploadButton } from "./UploadButton";

/** A property's photos and video tour: upload them, or paste links. Every change is saved as it's made. */
export function PropertyMediaEditor({ propertyId, photos, videoUrl, canUpload }: { propertyId: string; photos: string[]; videoUrl: string | null; canUpload: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const save = (nextPhotos: string[], nextVideo: string | null) => startSaving(async () => setError((await savePropertyMediaAction(propertyId, nextPhotos.join("\n"), nextVideo ?? "")).error ?? null));
  const small = "rounded-full bg-white/95 px-2.5 py-1 text-xs font-medium text-slate-900 shadow-sm hover:bg-white";
  return (
    <div className="mt-4 space-y-5" aria-busy={saving}>
      {error ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      <div>
        <h3 className="text-sm font-medium text-slate-700">Video tour</h3>
        {videoUrl ? (
          <div className="mt-2 space-y-2">
            <video src={videoUrl} controls playsInline preload="metadata" className="w-full rounded-xl bg-slate-900" />
            <button type="button" disabled={saving} onClick={() => save(photos, null)} className="text-sm text-slate-500 hover:text-slate-900">Take off this property</button>
          </div>
        ) : null}
        {canUpload ? <div className="mt-2"><UploadButton label={videoUrl ? "Replace the video tour" : "Upload a video tour"} accept={ACCEPT_VIDEO} source="property" propertyId={propertyId} onDone={([f]) => f && save(photos, fileSrc(f.id))} /></div> : null}
      </div>
      <div>
        <h3 className="text-sm font-medium text-slate-700">Photos</h3>
        {photos.length ? (
          <ul className="mt-2 grid grid-cols-2 gap-2">
            {photos.map((src, i) => (
              <li key={src} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt={`Photo ${i + 1}`} loading="lazy" className="aspect-[4/3] w-full rounded-xl object-cover" />
                <span className="absolute inset-x-2 bottom-2 flex flex-wrap gap-1.5">
                  {i === 0 ? <span className="rounded-full bg-slate-900 px-2.5 py-1 text-xs font-medium text-white">Cover</span> : <button type="button" disabled={saving} onClick={() => save([src, ...photos.filter((p) => p !== src)], videoUrl)} aria-label={`Make photo ${i + 1} the cover`} className={small}>Make cover</button>}
                  <button type="button" disabled={saving} onClick={() => save(photos.filter((p) => p !== src), videoUrl)} aria-label={`Take off photo ${i + 1}`} className={small}>Take off</button>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {canUpload ? <div className="mt-2"><UploadButton label="Upload photos" accept={ACCEPT_PHOTOS} multiple source="property" propertyId={propertyId} onDone={(files) => save([...photos, ...files.map((f) => fileSrc(f.id))], videoUrl)} /></div> : null}
      </div>
      <details open={!canUpload}>
        <summary className="w-fit cursor-pointer text-sm text-slate-500 hover:text-slate-900">Add from a link</summary>
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            save([...photos, String(form.get("photos") ?? "")], String(form.get("videoUrl") ?? "").trim() || videoUrl);
          }}
        >
          <div><label className={labelClass} htmlFor="photos">Photo links, one per line</label><textarea id="photos" name="photos" rows={3} placeholder="https://…/front.jpg" className={`mt-1 ${inputClass}`} /></div>
          <div><label className={labelClass} htmlFor="videoUrl">Video tour link (.mp4, .webm or .mov)</label><input id="videoUrl" name="videoUrl" type="url" placeholder="https://…/tour.mp4" className={`mt-1 ${inputClass}`} /></div>
          <button disabled={saving} className={subtleButtonClass}>Add</button>
        </form>
      </details>
    </div>
  );
}
