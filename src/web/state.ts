import { useEffect, useState, useSyncExternalStore } from "react";
import { detectFile, type DetectedFile } from "../files/detect";
import { jobQueue } from "../jobs/queue";
import type { Options } from "../operations/types";
import { serverStatus, type ServerStatus } from "../server/client";
import { getSettings, subscribeSettings } from "../settings";

/** React bindings of the non-React stores (job queue, settings, server status, file detection). */

export function useJobs() {
  return useSyncExternalStore(jobQueue.subscribe, jobQueue.getJobs);
}

export function useSettings() {
  return useSyncExternalStore(subscribeSettings, getSettings);
}

export function useServerStatus(): ServerStatus | undefined {
  const [status, setStatus] = useState<ServerStatus>();
  useEffect(() => {
    let alive = true;
    void serverStatus().then((value) => alive && setStatus(value));
    return () => {
      alive = false;
    };
  }, []);
  return status;
}

const detections = new WeakMap<File, Promise<DetectedFile>>();

/** Detection of a file from its first bytes, done once per File. */
export function detect(file: File): Promise<DetectedFile> {
  let detection = detections.get(file);
  if (!detection) {
    detection = detectFile(file);
    detections.set(file, detection);
  }
  return detection;
}

export function useDetected(files: File[]): Map<File, DetectedFile> {
  const [detected, setDetected] = useState(new Map<File, DetectedFile>());
  useEffect(() => {
    let alive = true;
    void Promise.all(files.map(async (file) => [file, await detect(file)] as const)).then((entries) => {
      if (alive) setDetected(new Map(entries));
    });
    return () => {
      alive = false;
    };
  }, [files]);
  return detected;
}

/**
 * Files dropped on the overview, handed to the tool the user picks next.
 * Module state: it survives the route change, not a page reload.
 */
let handoff: File[] = [];
let handoffOptions: Options = {};
export function setHandoffFiles(files: File[], options: Options = {}): void {
  handoff = files;
  handoffOptions = options;
}
export function takeHandoffFiles(): File[] {
  const files = handoff;
  handoff = [];
  return files;
}
/** Options picked before the tool opened: "PDF → PNG" sets the format of PDF en images. */
export function takeHandoffOptions(): Options {
  const options = handoffOptions;
  handoffOptions = {};
  return options;
}

/** Saves a Blob as a file, through a temporary link. */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name.split("/").pop() || "file";
  link.click();
  // Revoked later: some browsers start the download after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
