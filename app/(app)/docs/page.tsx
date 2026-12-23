import { DocsLibrary, type DocsSearch } from "@/components/docs/DocsLibrary";

export const metadata = { title: "Docs" };
export const dynamic = "force-dynamic";

export default function DocsPage({ searchParams }: { searchParams: DocsSearch }) {
  return <DocsLibrary searchParams={searchParams} />;
}
