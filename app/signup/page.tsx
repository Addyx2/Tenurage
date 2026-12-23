import Link from "next/link";

import { TenurageWordmark } from "@/components/Brand";

import { legalVisible } from "@/lib/company";
import { freeForNow, isChoice, PLANS } from "@/lib/plans/plans";

import { SignupForm } from "./SignupForm";

export const metadata = { title: "Create your agency" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const { plan } = await searchParams;
  const chosen = isChoice(plan) ? PLANS[plan] : null;
  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-16">
      <div className="w-full max-w-sm">
        <div className="mb-10"><TenurageWordmark /></div>
        <h1 className="headline text-3xl">Create your agency</h1>
        <p className="mb-6 mt-1 text-sm text-slate-500">You&apos;ll be its admin. You can add your team once you&apos;re in.</p>
        {chosen ? <p className="mb-6 rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700">You&apos;ve chosen <strong className="font-semibold text-slate-900">{chosen.name}</strong>{freeForNow() ? ", free for now" : `, £${chosen.price} a month`}. You can change it later in Accounts.</p> : null}
        <SignupForm plan={chosen?.key} />
        {legalVisible ? <p className="mt-4 text-center text-xs leading-relaxed text-slate-500">By creating an agency you accept the <Link href="/terms" target="_blank" className="underline">terms</Link> for it. Our <Link href="/privacy" target="_blank" className="underline">privacy policy</Link> says how we use your details.</p> : null}
        <p className="mt-6 text-center text-sm text-slate-500">Already on Tenurage? <Link href="/login" className="font-medium text-slate-900 underline">Sign in</Link></p>
      </div>
    </main>
  );
}
