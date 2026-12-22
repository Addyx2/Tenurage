import Link from "next/link";

import { TenurageWordmark } from "@/components/Brand";
import { emailAvailable } from "@/lib/email";

import { ForgotForm } from "./ForgotForm";

export const metadata = { title: "Forgotten password" };
export const dynamic = "force-dynamic";

export default function ForgotPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-16">
      <div className="w-full max-w-sm">
        <div className="mb-10"><TenurageWordmark /></div>
        <h1 className="headline mb-6 text-3xl">Forgotten your password?</h1>
        {emailAvailable() ? <ForgotForm /> : <p className="text-sm leading-relaxed text-slate-600">Ask an admin at your agency for a link to choose a new one. They&apos;ll find it in Teamline, under Manage access.</p>}
        <p className="mt-6 text-center text-sm text-slate-500"><Link href="/login" className="font-medium text-slate-900 underline">Back to sign in</Link></p>
      </div>
    </main>
  );
}
