import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { publicCatalogSnapshot } from "@/db/catalog-state";
import { productIdFromSegment, productPath } from "@/lib/catalog";
import { productCover } from "@/lib/product-cover";
import { OfferTime } from "../../offer-clock";
import Storefront from "../../storefront";
import MetaLandingPixel from "../../meta-landing-pixel";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ video?: string | string[] }> };
const site = new URL("https://alphaqueenofficial.com");

const getProduct = cache(async (segment: string) => {
  const id = productIdFromSegment(segment);
  if (!id) notFound();
  const { products, catalog } = await publicCatalogSnapshot();
  const product = products.find((item) => String(item.id) === id);
  if (!product) notFound();
  const inventory = catalog.find((item) => item.productId === product.id);
  const photo = productCover(product.id) ?? inventory?.media.find((media) => media.type === "image");
  return { product, photo, inventory };
});

const searchCopy: { match: RegExp; title: string; description: string }[] = [
  { match: /vitamin c face wash/i, title: "Vitamin C Face Wash, 100 ml | Alpha Queen", description: "Shop Alpha Queen Vitamin C Face Wash with orange, amla, lemon, papaya and pomegranate. A 100 ml daily cleanser for men and women." },
  { match: /premium hair oil/i, title: "Herbal Hair Oil for Hair & Scalp Care, 110 ml | Alpha Queen", description: "Shop Alpha Queen Herbal Premium Hair Oil, 110 ml. Made with 25 ingredients including bhringraj, amla and brahmi for regular hair and scalp care." },
  { match: /moisturizing lotion with aloe vera/i, title: "Moisturizing Lotion for Dry Skin, 100 ml | Alpha Queen", description: "Shop Alpha Queen moisturizing lotion with aloe vera, cucumber and natural oils. A 100 ml lotion for daily care of dry skin." },
  { match: /skin up face serum/i, title: "Skin Up Face Serum, 30 ml | Alpha Queen", description: "Shop Alpha Queen Skin Up Face Serum with orange, lemon, amla and saffron. A 30 ml serum for your daily skincare routine." },
  { match: /de pigment face serum/i, title: "De Pigment Face Serum for Uneven Skin Tone | Alpha Queen", description: "Shop Alpha Queen De Pigment Face Serum, 30 ml, with lotus, neroli and licorice extracts for the appearance of dark spots and uneven skin tone." },
  { match: /multani mitti.*soap/i, title: "Multani Mitti Soap, Pack of 3 × 100 g | Alpha Queen", description: "Shop Alpha Queen handmade Multani Mitti soap with aloe vera, neem, tea tree and turmeric. Three 100 g bars for daily cleansing." },
];

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const { product, photo } = await getProduct(id);
  const url = new URL(productPath(product), site);
  const copy = searchCopy.find((item) => item.match.test(product.name));
  const title = product.seoTitle || copy?.title || product.name;
  const description = product.seoDescription || copy?.description || `${product.category} · ${product.size} · ₹${product.price}. ${product.subtitle}`;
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

export default async function ProductSharePage({ params, searchParams }: Props) {
  const { product, photo, inventory } = await getProduct((await params).id);
  const { video } = await searchParams;
  const videoId = typeof video === "string" && /^\d{1,15}$/.test(video) ? video : undefined;
  const url = new URL(productPath(product), site).href;
  const structuredData = photo && inventory && product.price > 0 ? {
    "@context": "https://schema.org", "@type": "Product", name: product.name,
    image: new URL(photo.url, site).href, description: product.description || product.subtitle,
    brand: { "@type": "Brand", name: "Alpha Queen" },
    offers: { "@type": "Offer", url, priceCurrency: "INR", price: product.price,
      availability: inventory.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock" },
  } : null;
  return <>{structuredData && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }} />}{product.id === 15 && <style>{`.product-media-column video[src="/videos/hair-care-combo-1080x1920.mp4"]{width:min(100%,360px);height:auto;max-height:none;aspect-ratio:9/16;margin:1rem auto 0;background:transparent;object-fit:contain}`}</style>}<OfferTime now={Date.now()}><Storefront detail={{ product, inventory, videoId }} /></OfferTime>{productPath(product) === "/products/hair-bath-value-combo-16" && <MetaLandingPixel />}</>;
}
