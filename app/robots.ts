import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin/", "/api/", "/checkout/", "/profit-calculator/"],
    },
    sitemap: "https://alphaqueenofficial.com/sitemap.xml",
    host: "https://alphaqueenofficial.com",
  };
}
