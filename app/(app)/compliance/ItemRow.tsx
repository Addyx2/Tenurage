import Link from "next/link";

import { street } from "@/components/PropertyCard";
import { Badge } from "@/components/ui";
import { KINDS, STATE_TONE } from "@/lib/compliance";
import type { Item } from "@/lib/compliance-store";

/** One thing to track: whose it is, what state it's in, and a way in. `named` says what it is, for mixed lists. */
export function ItemRow({ item, named = false }: { item: Item; named?: boolean }) {
  const { property, record, status } = item;
  const kind = KINDS[item.kind].label;
  const place = property ? street(property.address) : named ? "Your agency" : kind;
  const detail = [named ? kind : property?.postcode, record?.rating ? `Rated ${record.rating}` : null, !named && record?.reference ? record.reference : null].filter(Boolean).join(" · ");
  return (
    <li className="border-t border-slate-200 first:border-t-0">
      <Link href={item.href} className="group flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3.5">
        <span className="min-w-0">
          <span className="block text-[15px] font-medium group-hover:underline">{place}</span>
          {detail ? <span className="block break-words text-sm text-slate-500">{detail}</span> : null}
        </span>
        <Badge tone={STATE_TONE[status.state]} className="tabular">{status.label}</Badge>
      </Link>
    </li>
  );
}
