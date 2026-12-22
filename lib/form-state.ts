// What a form's action hands back when it can't save: why, and what was typed,
// so nothing has to be typed again. `attempt` is the form's key, which makes
// the fields take the values.
export interface FormState {
  error?: string;
  values?: Record<string, string>;
  attempt?: number;
}

/** The form's own fields, without React's. */
export const formValues = (form: FormData): Record<string, string> => Object.fromEntries([...form].filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, String(v).trim()]));

export const failed = (prev: FormState, values: Record<string, string>, error: string): FormState => ({ error, values, attempt: (prev.attempt ?? 0) + 1 });
