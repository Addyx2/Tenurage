import { align, type Grey } from "@/lib/walkthroughs/align";

// Off the page's own thread, so the phone doesn't freeze while it works.
self.onmessage = (e: MessageEvent<Grey[]>) => self.postMessage(align(e.data));
