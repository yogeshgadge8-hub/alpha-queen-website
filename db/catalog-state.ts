import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { database, ensureSchema } from "@/db/mysql";
import { isStorefrontCategory, normalizeProductSlug, type Product } from "@/lib/catalog";

type ProductRow = RowDataPacket & { id: number; name: string; category: string; subtitle: string; price: number; old_price: number | null; shade: string; accent: string; form: Product["form"]; badge: string; size: string; concern: string; active: number; description: string | null; directions: string | null; precautions: string | null };
type InventoryRow = RowDataPacket & { product_id: number; stock: number; low_stock_threshold: number; updated_at: Date };
type MediaRow = RowDataPacket & { id: number; product_id: number; media_type: "image" | "video"; media_url: string; media_mime: string; alt_text: string; sort_order: number };
type ReviewRow = RowDataPacket & { id: number; product_id: number; customer_name: string; rating: number; title: string; review_text: string; media_url: string; media_mime: string; status: "pending" | "approved" | "rejected"; created_at: Date };
export type MediaUpload = { bytes: Uint8Array; mime: string; name: string };

const mapProduct = (row: ProductRow): Product => ({ id: Number(row.id), name: row.name, category: row.category, subtitle: row.subtitle, price: Number(row.price), oldPrice: row.old_price === null ? undefined : Number(row.old_price), rating: 0, reviews: 0, shade: row.shade, accent: row.accent, form: row.form, badge: row.badge || undefined, size: row.size, concern: row.concern, description: row.description ?? "", directions: row.directions ?? "", precautions: row.precautions ?? "", slug: row.slug ?? "", seoTitle: row.seo_title ?? "", seoDescription: row.seo_description ?? "", seoKeywords: row.seo_keywords ?? "", active: Boolean(row.active) });

async function validProductId(value: unknown) {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) throw new Error("Invalid product");
  const [rows] = await database().query<(RowDataPacket & { id: number })[]>("SELECT id FROM store_products WHERE id = ? LIMIT 1", [id]);
  if (!rows[0]) throw new Error("Invalid product");
  return id;
}

const clean = (value: unknown, max = 255) => String(value ?? "").trim().slice(0, max);
const money = (value: unknown, allowEmpty = false) => {
  if (allowEmpty && (value === "" || value === null || value === undefined)) return null;
  const amount = Math.round(Number(value));
  if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) throw new Error("Enter a valid price");
  return amount;
};
const decimalMoney = (value: unknown) => {
  const amount = Math.round(Number(value) * 100) / 100;
  if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) throw new Error("Enter a valid purchase cost");
  return amount;
};
const color = (value: unknown, fallback: string) => /^#[0-9a-f]{6}$/i.test(clean(value, 20)) ? clean(value, 20) : fallback;
const validUrl = (value: unknown) => { const url = clean(value, 1200); if (!url) return ""; const parsed = new URL(url); if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Use a valid http or https media URL"); return parsed.toString(); };
const validUpload = (upload: MediaUpload) => { const mime = clean(upload.mime, 100).toLowerCase(); if (!mime.startsWith("image/") && !["video/mp4", "video/webm"].includes(mime)) throw new Error("Upload a JPG, PNG, WEBP, MP4 or WEBM file"); if (!upload.bytes.length || upload.bytes.length > 5 * 1024 * 1024) throw new Error("Each media file must be 5 MB or smaller"); return { ...upload, mime, name: clean(upload.name, 255) }; };

export async function listProducts(includeInactive = false) {
  await ensureSchema();
  const [rows] = await database().query<ProductRow[]>(`SELECT id, name, category, subtitle, price, old_price, shade, accent, form, badge, size, concern, active, description, directions, precautions, slug, seo_title, seo_description, seo_keywords FROM store_products ${includeInactive ? "" : "WHERE active = 1"} ORDER BY id`);
  return rows.map(mapProduct).filter((product) => includeInactive || isStorefrontCategory(product.category));
}

export async function publicCatalogState(includeInactive = false) {
  await ensureSchema(); const products = await listProducts(includeInactive);
  const [inventoryRows] = await database().query<InventoryRow[]>("SELECT product_id, stock, low_stock_threshold, updated_at FROM inventory ORDER BY product_id");
  const [mediaRows] = await database().query<MediaRow[]>("SELECT id, product_id, media_type, media_url, media_mime, alt_text, sort_order FROM product_media ORDER BY product_id, sort_order, id");
  const [reviewRows] = await database().query<ReviewRow[]>("SELECT id, product_id, customer_name, rating, title, review_text, media_url, media_mime, status, created_at FROM reviews WHERE status = 'approved' ORDER BY created_at DESC LIMIT 200");
  return products.map((product) => { const inventory = inventoryRows.find((row) => Number(row.product_id) === product.id); const reviews = reviewRows.filter((row) => Number(row.product_id) === product.id).map((row) => ({ id: Number(row.id), customerName: row.customer_name, rating: Number(row.rating), title: row.title, text: row.review_text, mediaUrl: row.media_mime ? `/api/review-media/${row.id}` : row.media_url, mediaType: row.media_mime.startsWith("video/") || /\.(mp4|webm)(\?|$)/i.test(row.media_url) ? "video" : "image", createdAt: new Date(row.created_at).toISOString() })); const rating = reviews.length ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length : 0; return { productId: product.id, stock: Number(inventory?.stock ?? 0), lowStockThreshold: Number(inventory?.low_stock_threshold ?? 5), updatedAt: inventory ? new Date(inventory.updated_at).toISOString() : null, rating: Number(rating.toFixed(1)), reviewCount: reviews.length, reviews: reviews.slice(0, 8), media: mediaRows.filter((row) => Number(row.product_id) === product.id).map((row) => ({ id: Number(row.id), type: row.media_type, url: row.media_mime ? `/api/media/${row.id}` : row.media_url, alt: row.alt_text })) }; });
}

export async function publicCatalogSnapshot() { return { products: await listProducts(false), catalog: await publicCatalogState(false) }; }
export async function adminCatalogState() { await ensureSchema(); const [products, catalog] = await Promise.all([listProducts(true), publicCatalogState(true)]); const [costRows] = await database().query<(RowDataPacket & { id: number; purchase_cost: number })[]>("SELECT id, purchase_cost FROM store_products ORDER BY id"); const costs = new Map(costRows.map((row) => [Number(row.id), Number(row.purchase_cost)])); const [reviewRows] = await database().query<ReviewRow[]>("SELECT id, product_id, customer_name, rating, title, review_text, media_url, media_mime, status, created_at FROM reviews ORDER BY created_at DESC LIMIT 300"); return { products: products.map((product) => ({ ...product, purchaseCost: costs.get(product.id) ?? 0 })), catalog, reviews: reviewRows.map((row) => ({ id: Number(row.id), productId: Number(row.product_id), customerName: row.customer_name, rating: Number(row.rating), title: row.title, text: row.review_text, mediaUrl: row.media_mime ? `/api/review-media/${row.id}` : row.media_url, status: row.status, createdAt: new Date(row.created_at).toISOString() })) }; }

function productValues(body: Record<string, unknown>) {
  const name = clean(body.name, 180); const category = clean(body.category, 100); const price = money(body.price); const purchaseCost = decimalMoney(body.purchaseCost);
  if (name.length < 2 || category.length < 2) throw new Error("Product name and category are required");
  const form = ["pump", "tube", "jar", "soap", "combo"].includes(clean(body.form)) ? clean(body.form) as Product["form"] : "pump";
  return { slug: normalizeProductSlug(clean(body.slug, 120)), seoTitle: clean(body.seoTitle, 70), seoDescription: clean(body.seoDescription, 160), seoKeywords: clean(body.seoKeywords, 255), name, category, subtitle: clean(body.subtitle), price, purchaseCost, oldPrice: money(body.oldPrice, true), shade: color(body.shade, "#eaded2"), accent: color(body.accent, "#6f4436"), form, badge: clean(body.badge, 100), size: clean(body.size, 80), concern: clean(body.concern, 160), description: clean(body.description, 2000), directions: clean(body.directions, 1000), precautions: clean(body.precautions, 1000), active: body.active !== false };
}

export async function createProduct(value: unknown) {
  await ensureSchema(); const body = (value && typeof value === "object" ? value : {}) as Record<string, unknown>; const p = productValues(body); const now = new Date(); const connection = await database().getConnection();
  try { await connection.beginTransaction(); const [result] = await connection.execute<ResultSetHeader>(`INSERT INTO store_products (name, category, subtitle, price, purchase_cost, old_price, shade, accent, form, badge, size, concern, active, description, directions, precautions, slug, seo_title, seo_description, seo_keywords, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [p.name, p.category, p.subtitle, p.price, p.purchaseCost, p.oldPrice, p.shade, p.accent, p.form, p.badge, p.size, p.concern, p.active ? 1 : 0, p.description, p.directions, p.precautions, p.slug, p.seoTitle, p.seoDescription, p.seoKeywords, now, now]); await connection.execute("INSERT INTO inventory (product_id, stock, low_stock_threshold, updated_at) VALUES (?, 0, 5, ?)", [result.insertId, now]); await connection.commit(); return result.insertId; } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}

export async function updateProduct(value: unknown) { await ensureSchema(); const body = (value && typeof value === "object" ? value : {}) as Record<string, unknown>; const id = await validProductId(body.id); const p = productValues(body); await database().execute(`UPDATE store_products SET name=?, category=?, subtitle=?, price=?, purchase_cost=?, old_price=?, shade=?, accent=?, form=?, badge=?, size=?, concern=?, active=?, description=?, directions=?, precautions=?, slug=?, seo_title=?, seo_description=?, seo_keywords=?, updated_at=? WHERE id=?`, [p.name, p.category, p.subtitle, p.price, p.purchaseCost, p.oldPrice, p.shade, p.accent, p.form, p.badge, p.size, p.concern, p.active ? 1 : 0, p.description, p.directions, p.precautions, p.slug, p.seoTitle, p.seoDescription, p.seoKeywords, new Date(), id]); }

export async function updateInventory(productIdValue: unknown, stockValue: unknown, thresholdValue: unknown) { await ensureSchema(); const productId = await validProductId(productIdValue); const stock = Math.max(0, Math.min(1_000_000, Math.floor(Number(stockValue) || 0))); const threshold = Math.max(0, Math.min(10_000, Math.floor(Number(thresholdValue) || 0))); await database().execute("INSERT INTO inventory (product_id, stock, low_stock_threshold, updated_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE stock = VALUES(stock), low_stock_threshold = VALUES(low_stock_threshold), updated_at = VALUES(updated_at)", [productId, stock, threshold, new Date()]); }
export async function addMedia(productIdValue: unknown, typeValue: unknown, urlValue: unknown, altValue: unknown) { await ensureSchema(); const productId = await validProductId(productIdValue); const type = String(typeValue) === "video" ? "video" : "image"; const url = validUrl(urlValue); if (!url) throw new Error("Media URL is required"); await database().execute("INSERT INTO product_media (product_id, media_type, media_url, alt_text, sort_order, created_at) VALUES (?, ?, ?, ?, 0, ?)", [productId, type, url, clean(altValue), new Date()]); }
export async function addMediaFile(productIdValue: unknown, uploadValue: MediaUpload, altValue: unknown) { await ensureSchema(); const productId = await validProductId(productIdValue); const upload = validUpload(uploadValue); const type = upload.mime.startsWith("video/") ? "video" : "image"; await database().execute("INSERT INTO product_media (product_id, media_type, media_url, media_blob, media_mime, file_name, alt_text, sort_order, created_at) VALUES (?, ?, '', ?, ?, ?, ?, 0, ?)", [productId, type, upload.bytes, upload.mime, upload.name, clean(altValue), new Date()]); }
export async function deleteMedia(idValue: unknown) { await ensureSchema(); const id = Number(idValue); if (!Number.isInteger(id) || id < 1) throw new Error("Invalid media item"); await database().execute("DELETE FROM product_media WHERE id = ?", [id]); }

export async function createReview(value: unknown, uploadValue?: MediaUpload) {
  await ensureSchema(); const body = (value && typeof value === "object" ? value : {}) as Record<string, unknown>; const productId = await validProductId(body.productId); const orderId = clean(body.orderId).toUpperCase(); const mobile = String(body.mobile ?? "").replace(/\D/g, "").slice(-10); const customerName = clean(body.customerName, 100); const rating = Math.floor(Number(body.rating)); const title = clean(body.title, 160); const text = clean(body.text, 2500); const mediaUrl = validUrl(body.mediaUrl);
  if (customerName.length < 2) throw new Error("Enter your name"); if (!orderId.startsWith("AQ-") || mobile.length !== 10) throw new Error("Enter a valid paid order number and registered mobile number"); if (rating < 1 || rating > 5) throw new Error("Choose a rating from 1 to 5"); if (text.length < 10) throw new Error("Review must contain at least 10 characters");
  const [orderRows] = await database().query<(RowDataPacket & { items_json: string })[]>("SELECT items_json FROM orders WHERE id = ? AND mobile = ? AND payment_status = 'paid' LIMIT 1", [orderId, mobile]); const purchasedItems = orderRows[0] ? JSON.parse(orderRows[0].items_json) as { id: string }[] : []; if (!purchasedItems.some((item) => Number(item.id) === productId)) throw new Error("Paid order verification failed for this product"); const upload = uploadValue ? validUpload(uploadValue) : null; await database().execute("INSERT INTO reviews (product_id, customer_name, rating, title, review_text, media_url, media_blob, media_mime, file_name, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)", [productId, customerName, rating, title, text, mediaUrl, upload?.bytes ?? null, upload?.mime ?? "", upload?.name ?? "", new Date()]);
}
export async function moderateReview(idValue: unknown, statusValue: unknown) { await ensureSchema(); const id = Number(idValue); const status = String(statusValue); if (!Number.isInteger(id) || id < 1 || !["approved", "rejected"].includes(status)) throw new Error("Invalid review action"); await database().execute("UPDATE reviews SET status = ? WHERE id = ?", [status, id]); }
