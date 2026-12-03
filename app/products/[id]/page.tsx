import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { publicCatalogSnapshot } from "@/db/catalog-state";
import { productIdFromSegment, productPath } from "@/lib/catalog";
import Home from "../../page";

type Props = { params: Promise<{ id: string }> };
const site = new URL("https://alphaqueenofficial.com");

const getProduct = cache(async (segment: string) => {
  const id = productIdFromSegment(segment);
  if (!id) notFound();
  const { products, catalog } = await publicCatalogSnapshot();
  const product = products.find((item) => String(item.id) === id);
  if (!product) notFound();
  const photo = catalog.find((item) => item.productId === product.id)?.media.find((media) => media.type === "image");
  return { product, photo };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const { product, photo } = await getProduct(id);
  const url = new URL(productPath(product), site);
  const title = product.seoTitle || product.name;
  const description = product.seoDescription || `${product.category} · ${product.size} · ₹${product.price}. ${product.subtitle}`;
  const original = new URL(photo?.url || "/og.png", site);
  const image = original.origin === site.origin && original.pathname.startsWith("/api/media/")
    ? new URL(`/_next/image?${new URLSearchParams({ url: original.pathname, w: "640", q: "75" })}`, site)
    : original;
  return {
    title,
    description,
    keywords: product.seoKeywords?.split(",").map((keyword) => keyword.trim()).filter(Boolean),
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: "Alpha Queen Cosmetics", url, title, description, images: [{ url: image, alt: product.name }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function ProductSharePage({ params }: Props) {
  await getProduct((await params).id);
  return <Home />;
}
