import { requireUser } from "@/lib/auth";
import { teamlinePulse } from "@/lib/teamline/pulse";

import { TeamTabs } from "./TeamTabs";

export default async function TeamlineLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const { fresh, free, unread } = await teamlinePulse(user.id, user.agencyId);
  return (
    <>
      <TeamTabs inbox={fresh + free} chat={unread} />
      {children}
    </>
  );
}
