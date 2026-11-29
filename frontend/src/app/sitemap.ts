import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = ["", "/dashboard", "/map", "/report", "/ai-detection", "/analytics", "/lab"];
  const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const baseUrl =
    process.env.NEXT_PUBLIC_SITE_URL ||
    (vercelUrl ? `https://${vercelUrl}` : "http://localhost:3000");

  return routes.map((route) => ({
    url: new URL(route || "/", baseUrl).toString(),
    lastModified: new Date(),
  }));
}
