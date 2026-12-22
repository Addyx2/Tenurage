import Link from "next/link";
import { Fragment } from "react";

// What Swarmp writes: paragraphs, "- " lists, **bold** and links. It's laid out
// piece by piece and never as HTML, so nothing it repeats from a record can run.

const PIECE = /\*\*(.+?)\*\*|\[([^\]\n]+)\]\(([^()\s]+)\)/g;
const link = "underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900";

function Line({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let from = 0;
  for (const m of text.matchAll(PIECE)) {
    out.push(text.slice(from, m.index));
    const [, bold, label, to] = m;
    if (bold) out.push(<strong key={m.index} className="font-semibold"><Line text={bold} /></strong>);
    else if (/^\/(?!\/)/.test(to!)) out.push(<Link key={m.index} href={to!} className={link}>{label}</Link>);
    // The address shows too, in case it was written by someone else.
    else if (/^https:\/\//.test(to!)) out.push(<a key={m.index} href={to} target="_blank" rel="noreferrer nofollow" className={link} title={to}>{label}{label === to ? "" : ` (${new URL(to!).hostname})`}</a>);
    else out.push(m[0]);
    from = m.index + m[0].length;
  }
  out.push(text.slice(from));
  return <>{out.map((o, i) => <Fragment key={i}>{o}</Fragment>)}</>;
}

export function Words({ text }: { text: string }) {
  const blocks: { list: "ul" | "ol" | null; lines: string[] }[] = [];
  for (const raw of text.split("\n")) {
    const item = /^\s*(?:([-*•])|\d+[.)])\s+(.*)$/.exec(raw);
    const list = item ? (item[1] ? "ul" : "ol") : null;
    const last = blocks.at(-1);
    if (!raw.trim()) blocks.push({ list: null, lines: [] });
    else if (last && last.list === list && last.lines.length) last.lines.push(item ? item[2]! : raw);
    else blocks.push({ list, lines: [item ? item[2]! : raw.replace(/^#+\s+/, "")] });
  }
  return (
    <div className="space-y-2.5">
      {blocks.filter((b) => b.lines.length).map((b, i) => {
        if (!b.list) return <p key={i}>{b.lines.map((l, j) => <Fragment key={j}>{j ? <br /> : null}<Line text={l} /></Fragment>)}</p>;
        const List = b.list;
        return <List key={i} className={`space-y-1 pl-5 ${b.list === "ul" ? "list-disc" : "list-decimal"} marker:text-slate-400`}>{b.lines.map((l, j) => <li key={j}><Line text={l} /></li>)}</List>;
      })}
    </div>
  );
}
