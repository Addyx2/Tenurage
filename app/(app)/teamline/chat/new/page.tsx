import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { buttonClass, inputClass, labelClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

import { startChatAction } from "../actions";
import { PeoplePicker } from "../PeoplePicker";

export const metadata = { title: "New chat" };
export const dynamic = "force-dynamic";

export default async function NewChatPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { error } = await searchParams;
  const team = await prisma.user.findMany({ where: { agencyId: user.agencyId, deactivatedAt: null, id: { not: user.id } }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } });
  return (
    <div className="max-w-xl">
      <Link href="/teamline/chat" className="mt-6 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Chat</Link>
      <PageTitle title="New chat." description="Choose one person to message them, or several to make a group." />
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {team.length ? (
        <form action={startChatAction} className="space-y-5">
          <PeoplePicker people={team} />
          <div><label htmlFor="name" className={labelClass}>Group name <span className="font-normal text-slate-500">(optional)</span></label><input id="name" name="name" maxLength={60} placeholder="Saturday viewings" className={`mt-1 ${inputClass}`} /></div>
          <button className={buttonClass}>Start chat</button>
        </form>
      ) : <p className="text-sm text-slate-500">Nobody else is in Teamline yet. {user.role === "ADMIN" ? <Link href="/teamline" className="font-medium text-slate-900 underline">Add someone</Link> : "An admin can add them."}</p>}
    </div>
  );
}
