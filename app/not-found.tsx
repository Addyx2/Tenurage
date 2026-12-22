import Link from "next/link";

import { TenurageWordmark } from "@/components/Brand";
import { buttonClass } from "@/components/ui";

export const metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <main className="flex min-h-[70vh] items-center justify-center px-6 py-16">
      <div className="max-w-sm">
        <div className="mb-8"><TenurageWordmark /></div>
        <h1 className="headline text-3xl">That page isn&apos;t here.</h1>
        <p className="mb-6 mt-2 text-sm text-slate-500">It may have been deleted, or the link is wrong.</p>
        <Link href="/today" className={buttonClass}>Go to Today</Link>
      </div>
    </main>
  );
}
