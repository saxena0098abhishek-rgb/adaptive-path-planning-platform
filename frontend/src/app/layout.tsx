import type { Metadata, Viewport } from "next";
import { Manrope, Space_Grotesk } from "next/font/google";

import { AppHeader } from "@/components/navigation/AppHeader";
import { BottomNav } from "@/components/navigation/BottomNav";
import { PwaInstall } from "@/components/PwaInstall";
import "@/styles/globals.css";

const manrope = Manrope({ subsets: ["latin"], variable: "--font-manrope" });
const space = Space_Grotesk({ subsets: ["latin"], variable: "--font-space" });

export const metadata: Metadata = {
  title: "Adaptive Path Planning and Collision Avoidance",
  description: "Road safety navigation and autonomous vehicle laboratory for unstructured roads.",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#0A1320",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${manrope.variable} ${space.variable}`}>
      <body className="min-h-screen font-sans">
        <AppHeader />
        <main className="mx-auto max-w-7xl px-4 pb-28 pt-4 md:pb-8">{children}</main>
        <div className="fixed right-3 top-16 z-50">
          <PwaInstall />
        </div>
        <BottomNav />
      </body>
    </html>
  );
}
