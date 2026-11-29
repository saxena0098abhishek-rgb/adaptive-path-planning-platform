import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = ["", "/dashboard", "/map", "/report", "/ai-detection", "/analytics", "/lab"];
  return routes.map((route) => ({
    url: `http://localhost:3000${route}`,
    lastModified: new Date(),
  }));
}
