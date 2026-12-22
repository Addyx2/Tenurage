import { sendFile } from "@/lib/files/upload";

import type { Taken } from "./useCamera";

// Sends photos while the person carries on. Each one's fingerprint goes in
// the order they were taken, at once; the photos themselves follow, a few at a
// time. A dropped connection is tried again.

export interface Sent {
  shot: number;
  photoId: string;
}
type Answer = { ok: true; photoId: string; upload: { id: string; path: string; type: string; to: "blob" | "disk" } } | { ok: false; error: string };
const TRIES = 5;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Sending {
  private claims: Promise<unknown> = Promise.resolve();
  private busy = 0;
  private waiting: (() => void)[] = [];
  private jobs: Promise<Sent>[] = [];
  arrived = 0;
  stopped = false;
  constructor(private roomId: string, private changed: () => void) {}

  add(shot: number, yaw: number, t: Taken): Promise<Sent> {
    const job = this.send(shot, yaw, t);
    job.catch(() => {});
    this.jobs.push(job);
    return job;
  }
  /** Every photo, once they've all arrived. Fails if one can't. */
  all = () => Promise.all(this.jobs);

  private async claim(shot: number, yaw: number, t: Taken): Promise<Extract<Answer, { ok: true }>> {
    const mine = this.claims.then(async () => {
      for (let i = 0; ; i++) {
        if (this.stopped) throw new Error("Stopped.");
        const r = await fetch("/api/walkthroughs/photos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roomId: this.roomId, shot, yaw, pitch: t.pose.pitch, roll: t.pose.roll, width: t.width, height: t.height, size: t.blob.size, sha256: t.sha256, takenAt: t.takenAt, lat: t.lat, lng: t.lng, accuracy: t.accuracy, camera: t.camera }) }).then((x) => x.json() as Promise<Answer>).catch(() => null);
        if (r?.ok) return r;
        if (r || i >= TRIES) throw new Error(r?.error ?? "The connection dropped, so the photos aren't getting through.");
        await wait(1000 * 2 ** i);
      }
    });
    this.claims = mine.catch(() => {});
    return mine;
  }

  private async send(shot: number, yaw: number, t: Taken): Promise<Sent> {
    let claimed = await this.claim(shot, yaw, t);
    while (this.busy >= 3) await new Promise<void>((r) => this.waiting.push(r));
    this.busy++;
    try {
      for (let i = 0; ; i++) {
        const r = await sendFile(claimed.upload, t.blob, { finish: `/api/walkthroughs/photos/${claimed.photoId}` });
        if (r.ok) break;
        if (i >= TRIES || this.stopped) throw new Error(r.error);
        await wait(1000 * 2 ** i);
        const again = await this.claimAgain(shot, yaw, t);
        if (!again) break;
        claimed = again;
      }
      this.arrived++;
      this.changed();
      return { shot, photoId: claimed.photoId };
    } finally {
      this.busy--;
      this.waiting.shift()?.();
    }
  }
  /** Null when it had arrived after all, and only the answer was lost. */
  private async claimAgain(shot: number, yaw: number, t: Taken) {
    return this.claim(shot, yaw, t).catch((error: Error) => {
      if (/already been taken/.test(error.message)) return null;
      throw error;
    });
  }
}
