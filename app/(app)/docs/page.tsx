import { DocsLibrary, type DocsSearch } from "@/components/docs/DocsLibrary";

export const metadata = { title: "Docs" };
export const dynamic = "force-dynamic";

export default function DocsPage({ searchParams }: { searchParams: DocsSearch }) {
  return <DocsLibrary at="/docs" description="Everything the agency keeps: letters and particulars, photos, tour videos, certificates, and files shared with Swarmp. Everyone in the agency can see it." searchParams={searchParams} />;
}
