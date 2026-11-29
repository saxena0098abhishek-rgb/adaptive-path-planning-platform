"use client";

import dynamic from "next/dynamic";

export const MapViewDynamic = dynamic(() => import("@/components/maps/MapView").then((m) => m.MapView), {
  ssr: false,
  loading: () => <div className="panel h-full min-h-[300px] animate-pulse" />,
});
