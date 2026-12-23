import { join } from "node:path";
import PDFDocument from "pdfkit";
import sharp from "sharp";

// A report as a PDF: headings, text, tables and photos with captions. Used for
// anything that's sent outside the agency and has to look the same everywhere.

export interface ReportTable {
  columns: string[];
  /** The share of the page each column gets. Left out, the first gets the most. */
  widths?: number[];
  rows: string[][];
  /** Adds a row with the total of each column of money. Added up here, never by an AI. */
  total?: boolean;
}
export interface ReportSection {
  heading: string;
  text?: string;
  table?: ReportTable;
  photos?: { bytes: Uint8Array; caption: string; note: string }[];
}
export interface Report {
  title: string;
  agency: string;
  about?: string;
  made: string;
  sections: ReportSection[];
}

const font = (name: string) => join(process.cwd(), "lib/reports/fonts", name);
const INK = "#0f172a";
const GREY = "#64748b";
const LINE = "#e2e8f0";
const MARGIN = 50;
const GAP = 14;

const MONEY = /^\s*(-?)\s*£\s*(-?)([\d,]+)(?:\.(\d{1,2}))?\s*$/;
/** "£1,234.50" in pence, or null when it isn't money. */
export function pence(s: string): number | null {
  const m = MONEY.exec(s.replaceAll("−", "-"));
  return m ? (m[1] || m[2] ? -1 : 1) * (Number(m[3]!.replaceAll(",", "")) * 100 + Number((m[4] ?? "").padEnd(2, "0"))) : null;
}
const pounds = (p: number) => `${p < 0 ? "-" : ""}£${(Math.abs(p) / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The total row: "Total", and the sum under each column where every filled cell is money. */
export function totalRow({ columns, rows }: ReportTable): string[] {
  return columns.map((_, c) => {
    if (c === 0) return "Total";
    const cells = rows.map((r) => r[c] ?? "").filter((x) => x.trim());
    const amounts = cells.map(pence);
    return cells.length && amounts.every((a) => a !== null) ? pounds(amounts.reduce<number>((t, a) => t + a!, 0)) : "";
  });
}

/** Small enough that dozens fit in what a scheme or an inbox accepts, and the right way up. Null when it can't be opened. */
const small = (bytes: Uint8Array, side: number) =>
  sharp(bytes).rotate().resize(side, side, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 78 }).toBuffer({ resolveWithObject: true }).then(({ data, info }) => ({ data, w: info.width, h: info.height }), () => null);

export async function reportPdf(r: Report): Promise<Uint8Array> {
  const doc = new PDFDocument({ size: "A4", margin: MARGIN, bufferPages: true, font: font("inter-regular.ttf"), info: { Title: r.title, Author: r.agency }, lang: "en-GB" });
  const out: Buffer[] = [];
  doc.on("data", (c: Buffer) => out.push(c));
  const ended = new Promise<void>((resolve, reject) => doc.on("end", resolve).on("error", reject));
  doc.registerFont("text", font("inter-regular.ttf")).registerFont("bold", font("inter-semibold.ttf"));
  const width = doc.page.width - 2 * MARGIN;
  const bottom = () => doc.page.height - MARGIN - 20;
  const room = (h: number) => {
    if (doc.y + h > bottom()) doc.addPage();
  };
  const say = (s: string, size = 10, f = "text", colour = INK, options: PDFKit.Mixins.TextOptions = {}) => doc.font(f).fontSize(size).fillColor(colour).text(s, MARGIN, doc.y, { width, lineGap: 2.5, ...options });

  say(r.agency, 10, "bold", GREY);
  doc.moveDown(0.6);
  say(r.title, 22, "bold");
  doc.moveDown(0.3);
  say([r.about, `Made on ${r.made} with Tenurage`].filter(Boolean).join("\n"), 10, "text", GREY);
  doc.moveDown(0.8);

  let number = 0;
  for (const s of r.sections) {
    // A heading never sits alone at the foot of a page.
    room(90);
    doc.moveTo(MARGIN, doc.y).lineTo(MARGIN + width, doc.y).lineWidth(0.7).strokeColor(LINE).stroke();
    doc.y += 12;
    say(s.heading, 13, "bold");
    doc.moveDown(0.4);
    for (const line of (s.text ?? "").split("\n")) {
      if (!line.trim()) {
        doc.moveDown(0.4);
        continue;
      }
      const bullet = /^\s*[-•]\s+(.*)/.exec(line)?.[1];
      room(16);
      if (bullet) {
        const { y } = doc;
        doc.font("text").fontSize(10).fillColor(INK).text("•", MARGIN + 4, y, { width: 10, lineBreak: false });
        doc.text(bullet, MARGIN + 16, y, { width: width - 16, lineGap: 2.5 });
      } else say(line);
      doc.moveDown(0.15);
    }
    if (s.table?.rows.length) {
      const { columns, rows, total } = s.table;
      const row = (r: string[]) => columns.map((_, c) => r[c] ?? "");
      // Drawn here rather than with pdfkit's own table, which cuts words off cells that fit ("9 Aug…" for a date).
      const shares = s.table.widths?.length === columns.length ? s.table.widths : columns.map((_, c) => (columns.length === 1 ? 1 : c === 0 ? Math.max(0.3, 1 / columns.length) : (1 - Math.max(0.3, 1 / columns.length)) / (columns.length - 1)));
      const whole = shares.reduce((a, b) => a + b, 0);
      const wide = shares.map((x) => (x / whole) * width);
      const tallest = bottom() - MARGIN - 60;
      const draw = (cells: string[], strong = false) => {
        doc.font(strong ? "bold" : "text").fontSize(9);
        const tall = Math.min(tallest, Math.max(doc.currentLineHeight(true), ...cells.map((c, i) => (c ? doc.heightOfString(c, { width: wide[i]! - 12 }) : 0))));
        if (doc.y + tall + 12 > bottom()) {
          doc.addPage();
          if (!strong) draw(columns, true);
          doc.font(strong ? "bold" : "text").fontSize(9);
        }
        const y = doc.y;
        if (strong) doc.rect(MARGIN, y, width, tall + 12).fill("#f8fafc");
        let x = MARGIN;
        doc.fillColor(INK);
        cells.forEach((c, i) => {
          if (c) doc.text(c, x + 6, y + 6, { width: wide[i]! - 12, height: tall + 2, ellipsis: true });
          x += wide[i]!;
        });
        doc.moveTo(MARGIN, y + tall + 12).lineTo(MARGIN + width, y + tall + 12).lineWidth(0.7).strokeColor(LINE).stroke();
        doc.x = MARGIN;
        doc.y = y + tall + 12;
      };
      doc.moveDown(0.4);
      room(60);
      draw(columns, true);
      for (const r of rows) draw(row(r));
      if (total) draw(totalRow(s.table), true);
      doc.y += 8;
    }
    // Two across, so the start and the end sit side by side.
    const photos = s.photos ?? [];
    for (let i = 0; i < photos.length; i += 2) {
      const pair = photos.slice(i, i + 2);
      const each = (width - GAP) / 2;
      const placed = await Promise.all(pair.map(async (p) => ({ ...p, image: await small(p.bytes, 1200) })));
      const captions = placed.map((p) => `Photo ${++number}. ${p.caption}`);
      const tall = placed.map((p) => (p.image ? Math.min(230, (each * p.image.h) / p.image.w) : 40));
      const words = captions.map((c, k) => doc.font("text").fontSize(8.5).heightOfString(`${c}\n${placed[k]!.note}`, { width: each, lineGap: 1.5 }));
      const high = Math.max(...tall);
      doc.moveDown(0.5);
      room(high + Math.max(...words) + 14);
      const top = doc.y;
      placed.forEach((p, k) => {
        const x = MARGIN + k * (each + GAP);
        if (p.image) doc.image(p.image.data, x, top, { fit: [each, high] });
        else doc.font("text").fontSize(9).fillColor(GREY).text("This photo couldn't be opened.", x, top + 10, { width: each });
        doc.font("text").fontSize(8.5).fillColor(INK).text(captions[k]!, x, top + high + 5, { width: each, lineGap: 1.5 });
        doc.fillColor(GREY).text(p.note, x, doc.y, { width: each, lineGap: 1.5 });
      });
      doc.x = MARGIN;
      doc.y = top + high + Math.max(...words) + 10;
    }
    doc.moveDown(0.9);
  }

  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    // Writing below the margin would otherwise start another page.
    doc.page.margins.bottom = 0;
    doc.font("text").fontSize(8).fillColor(GREY);
    doc.text(r.title, MARGIN, doc.page.height - 36, { width: width - 90, height: 10, ellipsis: true, lineBreak: false });
    doc.text(`Page ${i + 1} of ${count}`, MARGIN + width - 80, doc.page.height - 36, { width: 80, align: "right", lineBreak: false });
  }
  doc.end();
  await ended;
  return new Uint8Array(Buffer.concat(out));
}
