import Link from "next/link";
import { KeyRound } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { buttonClass, EmptyState, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import type { Status } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { ownershipItems, percent, TENURES } from "@/lib/legals/owners";
import { ACTED_ON, ownershipFacts } from "@/lib/legals/owners-store";

import { Pills, Rows } from "../parts";

export const metadata = { title: "Ownerships" };
export const dynamic = "force-dynamic";

/** Every property the agency acts on, and who owns it. */
export default async function OwnershipsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requireUser();
  const show = (await searchParams).show ?? "";
  const properties = await prisma.property.findMany({ where: { agencyId: user.agencyId, ...ACTED_ON }, include: { ownership: { include: { owners: { include: { landlord: { select: { name: true } } }, orderBy: { shareBp: "desc" } } } } }, orderBy: { address: "asc" } });
  const all = properties.map((p) => {
    const o = p.ownership;
    const gaps = o ? ownershipItems(ownershipFacts(o, p.market)).filter((i) => i.status.state !== "ok" && i.status.state !== "none") : [];
    const status: Status = !o ? { state: "missing", label: "No owner recorded", date: null } : gaps.length ? { state: gaps[0]!.status.state, label: gaps.length === 1 ? `To add: ${gaps[0]!.label.toLowerCase().replace("proof they own it", "proof")}` : `${gaps.length} things to add`, date: null } : { state: "ok", label: "Complete", date: null };
    const owners = o?.owners.map((x) => (x.shareBp < 10_000 ? `${x.landlord.name} ${percent(x.shareBp)}` : x.landlord.name)).join(", ");
    return { id: p.id, href: `/legals/ownerships/${p.id}`, title: street(p.address), detail: owners, note: o?.tenure ? TENURES[o.tenure as keyof typeof TENURES] : undefined, status, owned: !!o, complete: !!o && !gaps.length };
  });
  const missing = all.filter((p) => !p.owned);
  const toAdd = all.filter((p) => p.owned && !p.complete);
  const rows = show === "missing" ? missing : show === "add" ? toAdd : all;
  return (
    <>
      <PageTitle title="Ownerships." subtitle={missing.length ? `${missing.length} with no owner yet.` : all.length ? "Every property has an owner." : undefined} description="Who owns each property, their shares, how it's held, and the consents needed to let it." actions={<Link href="/legals/landlords/new" className={subtleButtonClass}>Add a landlord</Link>} />
      {all.length ? (
        <div className="space-y-4">
          <Pills path="/legals/ownerships" value={show} options={[{ value: "", label: `All ${all.length}` }, { value: "missing", label: `No owner ${missing.length}` }, { value: "add", label: `Things to add ${toAdd.length}` }]} />
          {rows.length ? <Rows title="Properties" rows={rows} /> : <EmptyState icon={KeyRound} title="None" />}
        </div>
      ) : <EmptyState icon={KeyRound} title="No properties yet" description="Add a property, and record who owns it here." action={<Link href="/properties/new" className={buttonClass}>Add a property</Link>} />}
    </>
  );
}
