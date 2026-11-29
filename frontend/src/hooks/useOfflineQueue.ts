"use client";

import { useCallback, useEffect, useState } from "react";

const KEY = "hazard-report-queue-v1";

type QueueItem = {
  category: string;
  severity: string;
  latitude: string;
  longitude: string;
  description: string;
  createdAt: string;
};

function readQueue(): QueueItem[] {
  if (typeof window === "undefined") return [];
  const raw = localStorage.getItem(KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as QueueItem[];
  } catch {
    return [];
  }
}

function writeQueue(items: QueueItem[]) {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY, JSON.stringify(items));
}

export function useOfflineQueue(onFlush: (item: QueueItem) => Promise<void>) {
  const [queuedCount, setQueuedCount] = useState(0);

  const enqueue = useCallback((item: QueueItem) => {
    const q = readQueue();
    q.push(item);
    writeQueue(q);
    setQueuedCount(q.length);
  }, []);

  const flush = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    const q = readQueue();
    if (!q.length) return;

    const remaining: QueueItem[] = [];
    for (const item of q) {
      try {
        await onFlush(item);
      } catch {
        remaining.push(item);
      }
    }
    writeQueue(remaining);
    setQueuedCount(remaining.length);
  }, [onFlush]);

  useEffect(() => {
    setQueuedCount(readQueue().length);
    const handler = () => {
      void flush();
    };
    window.addEventListener("online", handler);
    return () => window.removeEventListener("online", handler);
  }, [flush]);

  return { enqueue, flush, queuedCount };
}
