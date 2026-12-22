import { DocsLibrary, type DocsSearch } from "@/components/docs/DocsLibrary";

export const metadata = { title: "Docs in Cornerstone" };
export const dynamic = "force-dynamic";

export default function CornerstoneDocsPage({ searchParams }: { searchParams: DocsSearch }) {
  return <DocsLibrary at="/cornerstone/docs" description="Every file the agency has, whichever product it came from. The files in Tenurage's Docs are here too: add, change or delete one in either place and it's the same in both." searchParams={searchParams} />;
}
