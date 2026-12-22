"use client";

import { inputClass, labelClass } from "@/components/ui";
import type { FormState } from "@/lib/form-state";

export const legend = "col-span-full border-t border-slate-200 pt-5 text-[15px] font-semibold";

/** The inputs of one form: each starts with what was just typed, or what's saved. */
export function fieldsFor(state: FormState, initial: Record<string, string>) {
  const v = (name: string) => state.values?.[name] ?? initial[name] ?? "";
  const hintOf = (name: string, hint?: string) => (hint ? <p id={`${name}-hint`} className="mt-1 text-xs text-slate-500">{hint}</p> : null);
  return {
    v,
    /** A tick box is left out of the form when it's off, so what was typed wins over what's saved. */
    on: (name: string) => (state.values ? state.values[name] === "on" : initial[name] === "on"),
    field: (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
      <div>
        <label className={labelClass} htmlFor={name}>{label}</label>
        <input id={name} name={name} defaultValue={v(name)} aria-describedby={hint ? `${name}-hint` : undefined} {...props} className={`mt-1 ${inputClass}`} />
        {hintOf(name, hint)}
      </div>
    ),
    select: (name: string, label: string, options: Record<string, string>, props: React.SelectHTMLAttributes<HTMLSelectElement> & { blank?: string } = {}, hint?: string) => {
      const { blank, ...rest } = props;
      return (
        <div>
          <label className={labelClass} htmlFor={name}>{label}</label>
          <select id={name} name={name} {...("value" in rest ? {} : { defaultValue: v(name) })} aria-describedby={hint ? `${name}-hint` : undefined} {...rest} className={`mt-1 ${inputClass}`}>
            {blank ? <option value="" disabled={rest.required}>{blank}</option> : null}
            {Object.entries(options).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          {hintOf(name, hint)}
        </div>
      );
    },
    area: (name: string, label: string, props: React.TextareaHTMLAttributes<HTMLTextAreaElement> = {}) => (
      <div className="col-span-full">
        <label className={labelClass} htmlFor={name}>{label}</label>
        <textarea id={name} name={name} rows={2} maxLength={2000} defaultValue={v(name)} {...props} className={`mt-1 ${inputClass}`} />
      </div>
    ),
  };
}

export function FormEnd({ error, pending, label, button }: { error?: string; pending: boolean; label: string; button: string }) {
  return (
    <>
      {error ? <p role="alert" className="col-span-full text-sm text-red-700">{error}</p> : null}
      <div className="col-span-full"><button disabled={pending} className={button}>{pending ? "Saving…" : label}</button></div>
    </>
  );
}
