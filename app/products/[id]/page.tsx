import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { publicCatalogSnapshot } from "@/db/catalog-state";
import Home from "../../page";

type Props = { params: Promise<{ id: string }> };
const site = new URL("https://alphaqueenofficial.com");

const getProduct = cache(async (id: string) => {
  if (!/^[1-9]\d*$/.test(id)) notFound();
  const { products, catalog } = await publicCatalogSnapshot();
  const product = products.find((item) => String(item.id) === id);
  if (!product) notFound();
  const photo = catalog.find((item) => item.productId === product.id)?.media.find((media) => media.type === "image");
  return { product, photo };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const { product, photo } = await getProduct(id);
  const url = new URL(`/products/${id}`, site);
  const description = `${product.category} · ${product.size} · ₹${product.price}. ${product.subtitle}`;
  const image = new URL(photo?.url || "/og.png", site);
  return {
    title: product.name,
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: "Alpha Queen Cosmetics", url, title: product.name, description, images: [{ url: image, alt: product.name }] },
    twitter: { card: "summary_large_image", title: product.name, description, images: [image] },
  };
}

export default async function ProductSharePage({ params }: Props) {
  await getProduct((await params).id);
  return <Home />;
}
