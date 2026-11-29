"use client";

import { useEffect, useRef, useState } from "react";

import { WS_URL } from "@/lib/config";

type Alert = {
  hazard_id: number;
  category: string;
  distance_m: number;
  severity: "low" | "medium" | "high";
  message: string;
};

export function useNavigationAlerts(enabled: boolean, position: { lat: number; lon: number; speed?: number | null } | null) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const lat = position?.lat;
  const lon = position?.lon;
  const speed = position?.speed ?? null;

  useEffect(() => {
    if (!enabled || lat === undefined || lon === undefined) return;
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ latitude: lat, longitude: lon, speed_mps: speed }));
    };

    ws.onmessage = (evt) => {
      try {
        const payload = JSON.parse(evt.data) as { alerts?: Alert[] };
        if (payload.alerts) {
          setAlerts(payload.alerts);
          if ("speechSynthesis" in window) {
            for (const alert of payload.alerts.slice(0, 1)) {
              window.speechSynthesis.speak(new SpeechSynthesisUtterance(alert.message));
            }
          }
          if (navigator.vibrate && payload.alerts.length > 0) {
            navigator.vibrate([120, 70, 120]);
          }
        }
      } catch {
        return;
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [enabled, lat, lon, speed]);

  useEffect(() => {
    if (!enabled || lat === undefined || lon === undefined || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ latitude: lat, longitude: lon, speed_mps: speed }));
  }, [enabled, lat, lon, speed]);

  return alerts;
}
