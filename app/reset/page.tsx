import type { Metadata } from "next";
import Link from "next/link";

import { TenurageWordmark } from "@/components/Brand";
import { userForResetToken } from "@/lib/reset";

import { ResetForm } from "./ResetForm";

// The address holds the link's token: keep it out of other sites' logs and search engines.
export const metadata: Metadata = { title: "Choose a password", referrer: "no-referrer", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const user = await userForResetToken(token);
  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-16">
      <div className="w-full max-w-sm">
        <div className="mb-10"><TenurageWordmark /></div>
        <h1 className="headline text-3xl">{user ? "Choose a password" : "This link no longer works"}</h1>
        {user ? (
          <>
            <p className="mb-6 mt-1 text-sm text-slate-500">For {user.email} at {user.agency.name}.</p>
            <ResetForm token={token} email={user.email} />
          </>
        ) : <p className="mt-3 text-sm text-slate-600">It has been used, or has run out. <Link href="/forgot" className="font-medium text-slate-900 underline">Get a new one</Link>.</p>}
      </div>
    </main>
  );
}
