"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { poseFromSensors, type Pose } from "@/lib/walkthroughs/geometry";
import { softwareCamera } from "@/lib/walkthroughs/rules";

export interface Taken {
  blob: Blob;
  sha256: string;
  width: number;
  height: number;
  takenAt: Date;
  pose: Pose;
  /** A small grey copy, for joining the photos up. */
  grey: { width: number; height: number; data: Uint8ClampedArray };
  lat?: number;
  lng?: number;
  accuracy?: number;
  camera: string;
}

type Sensors = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<"granted" | "denied"> };
const LONG_SIDE = 1600;
const GREY = 72;

/** The phone's own camera, its motion sensors and where it is. Photos only ever come out of the live picture. */
export function useCamera() {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const pose = useRef<(Pose & { at: number }) | null>(null);
  const place = useRef<GeolocationCoordinates | null>(null);
  const stops = useRef<(() => void)[]>([]);
  const [on, setOn] = useState(false);

  const stop = useCallback(() => {
    stops.current.forEach((f) => f());
    stops.current = [];
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    pose.current = null;
    setOn(false);
  }, []);
  useEffect(() => stop, [stop]);

  /** Has to be called straight from a press: iPhones only ask for the motion sensors then. */
  const start = useCallback(async ({ motion }: { motion: boolean }): Promise<string | null> => {
    stop();
    if (!navigator.mediaDevices?.getUserMedia) return "This browser can't use the camera. Open Tenurage in Safari or Chrome.";
    if (motion) {
      const asks = typeof DeviceOrientationEvent === "undefined" ? undefined : (DeviceOrientationEvent as Sensors).requestPermission;
      if (asks && (await asks.call(DeviceOrientationEvent).catch(() => "denied")) !== "granted") return "Tenurage needs the motion sensors to know which way the phone is pointing. Close this tab, open it again and choose Allow.";
      const turned = (e: DeviceOrientationEvent) => {
        if (e.alpha === null || e.beta === null || e.gamma === null) return;
        pose.current = { ...poseFromSensors(e.alpha, e.beta, e.gamma, screen.orientation?.angle ?? 0), at: performance.now() };
      };
      window.addEventListener("deviceorientation", turned);
      stops.current.push(() => window.removeEventListener("deviceorientation", turned));
    }
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 2048 }, height: { ideal: 1536 } } });
    } catch (error) {
      stop();
      return (error as Error).name === "NotAllowedError" ? "Tenurage isn't allowed to use the camera. Allow it in the browser's settings for this site, then try again." : "The camera couldn't be opened. Close anything else that's using it, then try again.";
    }
    stream.current = media;
    if (softwareCamera(media.getVideoTracks()[0]?.label ?? "")) {
      stop();
      return "That's a software camera. Walkthroughs only take photos from a real one.";
    }
    if (motion) {
      for (let i = 0; i < 20 && !pose.current; i++) await new Promise((r) => setTimeout(r, 100));
      if (!pose.current) {
        stop();
        return "This device has no motion sensors, so it can't photograph a room. Sign in to Tenurage on a phone and open Walkthroughs there.";
      }
    }
    const v = video.current;
    if (!v) {
      stop();
      return "The camera couldn't be opened. Try again.";
    }
    v.srcObject = media;
    await v.play().catch(() => {});
    if (navigator.geolocation) {
      const id = navigator.geolocation.watchPosition((p) => { place.current = p.coords; }, () => {}, { enableHighAccuracy: true, maximumAge: 30_000 });
      stops.current.push(() => navigator.geolocation.clearWatch(id));
    }
    const lock = await navigator.wakeLock?.request("screen").catch(() => null);
    if (lock) stops.current.push(() => void lock.release());
    setOn(true);
    return null;
  }, [stop]);

  const take = useCallback(async (): Promise<Taken | null> => {
    const v = video.current;
    const track = stream.current?.getVideoTracks()[0];
    if (!v?.videoWidth || track?.readyState !== "live") return null;
    const takenAt = new Date();
    const at = pose.current;
    const scale = Math.min(1, LONG_SIDE / Math.max(v.videoWidth, v.videoHeight));
    const [width, height] = [Math.round(v.videoWidth * scale), Math.round(v.videoHeight * scale)];
    const draw = (w: number, h: number) => {
      const c = document.createElement("canvas");
      [c.width, c.height] = [w, h];
      const g = c.getContext("2d")!;
      g.imageSmoothingQuality = "high";
      g.drawImage(v, 0, 0, w, h);
      return { c, g };
    };
    const { c } = draw(width, height);
    const [gw, gh] = height >= width ? [Math.round((GREY * width) / height), GREY] : [GREY, Math.round((GREY * height) / width)];
    const small = draw(gw, gh).g.getImageData(0, 0, gw, gh).data;
    const data = new Uint8ClampedArray(gw * gh);
    for (let i = 0; i < data.length; i++) data[i] = 0.3 * small[i * 4]! + 0.59 * small[i * 4 + 1]! + 0.11 * small[i * 4 + 2]!;
    const blob = await new Promise<Blob | null>((done) => c.toBlob(done, "image/jpeg", 0.82));
    if (!blob) return null;
    const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    const p = place.current;
    return {
      blob, width, height, takenAt, camera: track.label,
      sha256: [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join(""),
      pose: at ?? { yaw: 0, pitch: 0, roll: 0 },
      grey: { width: gw, height: gh, data },
      ...(p ? { lat: p.latitude, lng: p.longitude, accuracy: p.accuracy } : {}),
    };
  }, []);

  return { video, pose, on, start, stop, take };
}
