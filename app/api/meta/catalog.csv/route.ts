import { publicCatalogSnapshot } from "@/db/catalog-state";
import { productPath } from "@/lib/catalog";
import { productCover } from "@/lib/product-cover";

export const dynamic = "force-dynamic";
const origin = "https://alphaqueenofficial.com";
const csv = (fields: (string | number)[]) => fields.map(value =>
  '"' + String(value).replace(/\s+/g, " ").replaceAll('"', '""') + '"').join(",");

export async function GET() {
  const { products, catalog } = await publicCatalogSnapshot();
  const rows = [csv(["id","title","description","availability","condition","price","link","image_link","brand"])];
  for (const product of products) {
    const record = catalog.find(c => c.productId === product.id);
    const image = productCover(product.id) ?? record?.media.find(m => m.type === "image");
    if (!image?.url || !record || !(product.price > 0)) continue;
    const photo = new URL(image.url, origin);
    if (photo.protocol !== "https:" || photo.username || photo.password) continue;
    rows.push(csv([product.id, product.name.slice(0,200),
      (product.description || product.subtitle || product.name).slice(0,9999),
      record.stock > 0 ? "in stock" : "out of stock", "new", product.price.toFixed(2) + " INR",
      new URL(productPath(product), origin).href, photo.href, "ALPHA QUEEN"]));
  }
  if (rows.length === 1) return new Response(null, {status:503});
  return new Response(rows.join("\r\n")+"\r\n", { headers: {
    "Content-Type": "text/csv; charset=utf-8", "Cache-Control":"no-store",
  }});
}
