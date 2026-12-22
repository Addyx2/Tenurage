import { ASSISTANT } from "@/lib/assistant";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";

import "./globals.css";

// Google's fonts, kept here so a build never waits on Google. The -ext files
// cover accented letters such as the Polish ł, and load only when a page has one.
const interTight = localFont({ src: "./fonts/inter-tight-latin.woff2", weight: "400 700", variable: "--font-inter-tight", display: "swap", declarations: [{ prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" }] });
const interTightExt = localFont({ src: "./fonts/inter-tight-latin-ext.woff2", weight: "400 700", variable: "--font-inter-tight-ext", display: "swap", preload: false, adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" }] });
const instrument = localFont({ src: [{ path: "./fonts/instrument-serif-latin.woff2", weight: "400", style: "normal" }, { path: "./fonts/instrument-serif-italic-latin.woff2", weight: "400", style: "italic" }], variable: "--font-instrument", display: "swap", adjustFontFallback: "Times New Roman", declarations: [{ prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" }] });
const instrumentExt = localFont({ src: [{ path: "./fonts/instrument-serif-latin-ext.woff2", weight: "400", style: "normal" }, { path: "./fonts/instrument-serif-italic-latin-ext.woff2", weight: "400", style: "italic" }], variable: "--font-instrument-ext", display: "swap", preload: false, adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" }] });

export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1, viewportFit: "cover" };

export const metadata: Metadata = {
  title: { default: "Tenurage: the AI-run estate and letting agency", template: "%s · Tenurage" },
  description: `Tenurage runs your viewings, applicants and paperwork with AI: Swarmp Push texts applicants and books viewings, ${ASSISTANT} works with your office, Docs drafts the paperwork.`,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" className={[interTight, interTightExt, instrument, instrumentExt].map((f) => f.variable).join(" ")}>
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
