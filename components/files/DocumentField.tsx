"use client";

import { FileText } from "lucide-react";
import { useRef, useState } from "react";

import { inputClass, labelClass } from "@/components/ui";
import { ACCEPT_PAPERWORK, isFileHref, type FileSource } from "@/lib/files/types";

import { useUpload } from "./useUpload";

/** A form's "link" field: upload the document to Docs, or paste a link to where it's already kept. */
export function DocumentField({ label, initial = "", source, propertyId }: { label: string; initial?: string; source: FileSource; propertyId?: string }) {
  const [link, setLink] = useState(initial);
  const [name, setName] = useState("The document, in Docs");
  const { upload, progress, errors, clearErrors } = useUpload(source, propertyId);
  const field = useRef<HTMLInputElement>(null);
  return (
    <div>
      <label htmlFor="link" className={labelClass}>{label}</label>
      {isFileHref(link) ? (
        <div className="mt-1 flex items-center gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm">
          <FileText className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <a href={link} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate font-medium underline">{name}</a>
          <button type="button" onClick={() => setLink("")} className="text-slate-500 hover:text-slate-900">Take off</button>
          <input type="hidden" name="link" value={link} />
        </div>
      ) : (
        <>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <input ref={field} id="link" name="link" type="url" placeholder="https://…" value={link} readOnly={!!progress} onChange={(e) => setLink(e.target.value)} aria-describedby="link-hint" className={`${inputClass} min-w-48 flex-1`} />
            <input
              type="file"
              accept={ACCEPT_PAPERWORK}
              aria-label={`Upload ${label.replace(" (optional)", "").toLowerCase()}`}
              disabled={!!progress}
              className="w-full text-sm text-slate-600 file:mr-3 file:cursor-pointer file:rounded-full file:border file:border-solid file:border-slate-200 file:bg-white file:px-4 file:py-2.5 file:text-sm file:font-medium file:text-slate-900 hover:file:bg-slate-50"
              onChange={async (e) => {
                const picked = e.target.files?.[0];
                if (!picked) return;
                const input = e.target;
                // Saving now would leave the document out.
                field.current?.setCustomValidity("Wait for the upload to finish.");
                const [saved] = await upload([picked]);
                field.current?.setCustomValidity("");
                input.value = "";
                if (!saved) return;
                clearErrors();
                setName(saved.name);
                setLink(saved.href);
              }}
            />
          </div>
          <p id="link-hint" aria-live="polite" className="tabular mt-1 text-xs text-slate-500">{progress ?? "Upload it to Docs, or paste a link to where you already keep it."}</p>
          {errors.map((error) => <p key={error} role="alert" className="mt-1 text-sm text-red-700">{error}</p>)}
        </>
      )}
    </div>
  );
}
