export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "/api/v1";

export const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL ||
  (typeof window === "undefined"
    ? "/api/v1/ws/navigation"
    : `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/api/v1/ws/navigation`);

export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "Adaptive Path Planning";
