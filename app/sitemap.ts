import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: "https://alphaqueenofficial.com/",
      lastModified: new Date("2026-09-10"),
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: "https://alphaqueenofficial.com/policies",
      lastModified: new Date("2026-09-10"),
      changeFrequency: "monthly",
      priority: 0.4,
    },
  ];
}
