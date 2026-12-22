"use client";

import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { assetPriceAction, lookUpAction, photosAction } from "@/app/(app)/properties/[id]/assets/actions";
import { UploadButton } from "@/components/files/UploadButton";
import { PriceForm } from "@/components/PriceForm";
import { aiButtonClass, inputClass, subtleButtonClass } from "@/components/ui";
import { ACCEPT_PHOTOS, type FileInfo } from "@/lib/files/types";

const LOST = "The connection dropped. Refresh to see what was saved.";

/** Has Swarmp look up one asset, or several one after another. */
export function LookUp({ ids, label }: { ids: string[]; label: string }) {
  const router = useRouter();
  const [at, setAt] = useState<number | null>(null);
  const [said, setSaid] = useState<{ error?: string; note?: string }>({});
  const stop = useRef(false);
  async function run() {
    stop.current = false;
    setSaid({});
    let found = 0;
    let did = 0;
    let error: string | undefined;
    for (const [i, id] of ids.entries()) {
      if (stop.current) break;
      setAt(i);
      const r = await lookUpAction(id).catch(() => ({ error: LOST, found: false }));
      if (r.error) { error = r.error; break; }
      did++;
      if (r.found) found++;
    }
    setAt(null);
    setSaid({ error, note: did && !found ? "Swarmp found nothing to add." : undefined });
    router.refresh();
  }
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={run} disabled={at !== null} className={aiButtonClass}><Sparkles className="h-4 w-4" aria-hidden="true" /> <span className="tabular" aria-live="polite">{at === null ? label : ids.length > 1 ? `Looking up ${at + 1} of ${ids.length}…` : "Looking it up…"}</span></button>
        {at !== null && ids.length > 1 ? <button type="button" onClick={() => (stop.current = true)} className={subtleButtonClass}>Stop after this one</button> : null}
      </div>
      {said.error ? <p role="alert" className="mt-2 max-w-md text-sm text-red-700">{said.error}</p> : said.note ? <p role="status" className="mt-2 text-sm text-slate-500">{said.note}</p> : null}
    </div>
  );
}

/** Uploads photos of a room or a label, and has Swarmp name what they show. */
export function FromPhotos({ propertyId, rooms }: { propertyId: string; rooms: string[] }) {
  const router = useRouter();
  const [room, setRoom] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ error?: string; note?: string }>({});
  async function name(files: FileInfo[]) {
    setBusy(true);
    setSaid({});
    const r = await photosAction(propertyId, files.map((f) => f.id), room).catch(() => ({ error: LOST, found: undefined }));
    setBusy(false);
    setSaid({ error: r.error, note: r.found === 0 ? "Swarmp found nothing to add." : files.length > 8 ? "Swarmp looked at the first 8 photos." : undefined });
    router.refresh();
  }
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Room the photos are of" list="photo-rooms" value={room} onChange={(e) => setRoom(e.target.value)} maxLength={60} placeholder="Room (optional)" className={`${inputClass} w-44`} />
        <datalist id="photo-rooms">{rooms.map((r) => <option key={r} value={r} />)}</datalist>
        {busy ? <p role="status" className="flex items-center gap-2 text-sm text-ai-700"><Sparkles className="h-4 w-4 text-ai-500" aria-hidden="true" /> Swarmp is looking through them…</p> : <UploadButton label="Upload photos" accept={ACCEPT_PHOTOS} source="property" propertyId={propertyId} multiple onDone={name} />}
      </div>
      {said.error ? <p role="alert" className="mt-2 max-w-md text-sm text-red-700">{said.error}</p> : said.note ? <p role="status" className="mt-2 text-sm text-slate-500">{said.note}</p> : null}
    </div>
  );
}

export function AssetPrice({ item, canSearch }: { item: Parameters<typeof PriceForm>[0]["item"]; canSearch: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-4">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={subtleButtonClass}>{item.pricePence === null ? "Find its price" : "Change price"}</button>
      {open ? <div className="mt-3 rounded-xl bg-slate-50 p-4"><PriceForm item={item} canSearch={canSearch} save={assetPriceAction} done={() => setOpen(false)} /></div> : null}
    </div>
  );
}
