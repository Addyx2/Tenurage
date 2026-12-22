"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Paperclip, Square } from "lucide-react";

import { useUpload } from "@/components/files/useUpload";
import { ASSISTANT } from "@/lib/assistant";
import { ACCEPT } from "@/lib/files/types";
import { MAX_ASK, MAX_FILES, type ChatFile } from "@/lib/swarmp/types";
import { cn } from "@/lib/utils";

import { FileChip } from "./Conversation";
import { SkillPicker } from "./Skills";
import { MODEL_KEY, type Swarmp } from "./useSwarmp";

export interface ModelOption {
  key: string;
  name: string;
  note: string;
}

const round = "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40";

/** Where you write to Swarmp, add files and choose which AI answers. */
export function Composer({ swarmp, models, draft = "", autoFocus = false }: { swarmp: Swarmp; models: ModelOption[]; draft?: string; autoFocus?: boolean }) {
  const page = usePathname();
  const [text, setText] = useState(draft);
  const [files, setFiles] = useState<ChatFile[]>([]);
  const [over, setOver] = useState(false);
  const [model, setModel] = useState("");
  const { upload, progress, errors } = useUpload("swarmp");
  const field = useRef<HTMLTextAreaElement>(null);
  const busy = !!swarmp.live;

  useEffect(() => {
    try {
      const last = localStorage.getItem(MODEL_KEY);
      if (last && models.some((m) => m.key === last)) setModel(last);
    } catch {}
  }, [models]);
  useEffect(() => {
    if (autoFocus) field.current?.focus({ preventScroll: true });
  }, [autoFocus]);
  // Grows with what's written, up to a point.
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  const add = async (picked: File[]) => {
    const saved = await upload(picked.slice(0, MAX_FILES - files.length));
    setFiles((all) => [...all, ...saved]);
  };
  const send = async () => {
    const said = text.trim();
    if ((!said && !files.length) || busy || progress) return;
    setText("");
    setFiles([]);
    // Not sent: give it back to try again.
    if (!(await swarmp.say(said, files, page, model || undefined))) {
      setText((now) => now || said);
      setFiles((now) => (now.length ? now : files));
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setOver(false);
          void add([...e.dataTransfer.files]);
        }}
        className={cn("rounded-3xl border bg-white p-2 transition focus-within:border-slate-900", over ? "border-ai-500 bg-ai-50" : "border-slate-300")}
      >
        {files.length ? <div className="flex flex-wrap gap-1.5 px-2 pb-1 pt-1.5">{files.map((f) => <FileChip key={f.id} file={f} onRemove={() => setFiles((all) => all.filter((x) => x.id !== f.id))} />)}</div> : null}
        <textarea
          ref={field}
          rows={1}
          value={text}
          maxLength={MAX_ASK}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void send();
          }}
          onPaste={(e) => {
            const pasted = [...e.clipboardData.files];
            if (!pasted.length) return;
            e.preventDefault();
            void add(pasted);
          }}
          placeholder={over ? "Drop to add" : `Ask ${ASSISTANT}, or tell it what to do`}
          aria-label={`Message to ${ASSISTANT}`}
          className="block w-full resize-none bg-transparent px-2.5 py-2 text-base outline-none placeholder:text-slate-500 focus-visible:outline-none md:text-sm"
        />
        <div className="flex items-center gap-1.5">
          <label title="Add files" className={cn(round, "cursor-pointer text-slate-600 focus-within:ring-2 focus-within:ring-slate-900 hover:bg-slate-100", (progress || files.length >= MAX_FILES) && "pointer-events-none opacity-40")}>
            <Paperclip className="h-[18px] w-[18px]" aria-hidden="true" />
            <span className="sr-only">Add files</span>
            <input
              type="file"
              multiple
              accept={ACCEPT}
              disabled={!!progress || files.length >= MAX_FILES}
              className="sr-only"
              onChange={(e) => {
                const picked = [...(e.target.files ?? [])];
                e.target.value = "";
                void add(picked);
              }}
            />
          </label>
          <SkillPicker
            page={page}
            className={cn(round, "text-slate-600 hover:bg-slate-100")}
            onPick={(words) => {
              setText((now) => `${words}${now}`);
              field.current?.focus();
            }}
          />
          {models.length > 1 ? (
            <select
              value={model || models[0]!.key}
              onChange={(e) => {
                setModel(e.target.value);
                try {
                  localStorage.setItem(MODEL_KEY, e.target.value);
                } catch {}
              }}
              aria-label="Which AI answers"
              className="min-w-0 max-w-[190px] truncate rounded-full bg-transparent px-2 py-1.5 text-xs text-slate-600 outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-900"
            >
              {models.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}
            </select>
          ) : null}
          <span className="tabular min-w-0 flex-1 truncate text-xs text-slate-500" aria-live="polite">{progress}</span>
          {busy ? (
            <button type="button" onClick={swarmp.stop} aria-label="Stop" className={cn(round, "bg-slate-900 text-white")}><Square className="h-3.5 w-3.5 fill-current" /></button>
          ) : (
            <button type="submit" disabled={(!text.trim() && !files.length) || !!progress} aria-label="Send" className={cn(round, "bg-slate-900 text-white")}><ArrowUp className="h-[18px] w-[18px]" /></button>
          )}
        </div>
      </form>
      {errors.map((e) => <p key={e} role="alert" className="mt-2 px-2 text-sm text-red-700">{e}</p>)}
      <p className="mt-2 px-2 text-center text-xs text-slate-500">{files.length || progress ? "Files you add are kept in Docs, where colleagues can see them." : `${ASSISTANT} can get things wrong. Nothing changes until you approve it.`}</p>
    </div>
  );
}
