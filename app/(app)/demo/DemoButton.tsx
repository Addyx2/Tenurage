"use client";

import { useFormStatus } from "react-dom";

/** Filling a demo takes a few seconds, so it says so. */
export function DemoButton({ label, busy, className }: { label: string; busy: string; className: string }) {
  const { pending } = useFormStatus();
  return <button disabled={pending} className={className}>{pending ? busy : label}</button>;
}
