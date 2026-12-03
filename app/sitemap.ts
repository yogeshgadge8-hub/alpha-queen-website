import type { MetadataRoute } from "next";
import { listProducts } from "@/db/catalog-state";
import { productPath } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const products = await listProducts().catch(() => []);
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
    ...products.map((product) => ({ url: `https://alphaqueenofficial.com${productPath(product)}` })),
  ];
}
