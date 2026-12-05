"use client";

import { useCallback, useEffect, useState } from "react";
import { productCategoryNames, productDiscountPercent, productPath, type Product } from "@/lib/catalog";

type Media = { id: number; type: "image" | "video"; url: string; alt: string };
type CatalogState = { productId: number; stock: number; lowStockThreshold: number; rating: number; reviewCount: number; media: Media[] };
type Review = { id: number; productId: number; customerName: string; rating: number; title: string; text: string; mediaUrl: string; status: "pending" | "approved" | "rejected"; createdAt: string };
type StockDraft = { stock: string; threshold: string; type: "image" | "video"; url: string };
type AdminProduct = Product & { purchaseCost: number };
type ProductDraft = Omit<AdminProduct, "id" | "rating" | "reviews">;

const legacyDemoNames = new Map([
  [1, "Royal Oat Body Wash"],
  [4, "Aqua Calm Body Wash"],
  [5, "Berry Bright Face Wash"],
  [6, "Sandal Smooth Scrub"],
]);

const isLegacyDemo = (product: AdminProduct) =>
  product.active === false && legacyDemoNames.get(product.id) === product.name;

const emptyProduct: ProductDraft = { name: "", category: "", subtitle: "", price: 0, purchaseCost: 0, oldPrice: undefined, shade: "#eaded2", accent: "#6f4436", form: "pump", badge: "", size: "", concern: "", active: true };
const productTemplates: { label: string; note: string; product: ProductDraft }[] = [
  { label: "Herbal Soap", note: "100 g bathing bar", product: { ...emptyProduct, name: "Herbal Bathing Soap", category: "Herbal Soap", subtitle: "Ayurvedic herbs + nourishing oils", form: "soap", badge: "New", size: "100 g", concern: "Daily cleansing", shade: "#d8dfc2", accent: "#4f6338", active: false } },
  { label: "Ayurvedic Hair Oil", note: "Hair-care bottle", product: { ...emptyProduct, name: "Ayurvedic Herbal Hair Oil", category: "Ayurvedic Hair Care", subtitle: "Traditional herbs + botanical oils", form: "pump", badge: "New", size: "100 ml", concern: "Hair nourishment", shade: "#d8e1d0", accent: "#465b39", active: false } },
  { label: "Herbal Face Pack", note: "Powder or mask jar", product: { ...emptyProduct, name: "Ayurvedic Herbal Face Pack", category: "Herbal Skin Care", subtitle: "Herbal powder blend", form: "jar", badge: "New", size: "100 g", concern: "Fresh-looking skin", shade: "#eadbbf", accent: "#74552d", active: false } },
  { label: "Combo Offer", note: "Bundle sold as one SKU", product: { ...emptyProduct, name: "Herbal Care Combo", category: "Combo Offers", subtitle: "Add all products included in this combo", form: "combo", badge: "Combo offer", size: "1 combo", concern: "Complete care routine", shade: "#e8dce8", accent: "#68466d", active: false } },
];

function ProductFields({ value, onChange }: { value: Omit<AdminProduct, "rating" | "reviews">; onChange: (patch: Partial<AdminProduct>) => void }) {
  const discount = productDiscountPercent(value.oldPrice, value.price);
  return <div className="product-editor-grid">
    <label><span>Product name *</span><input maxLength={180} value={value.name} onChange={(e) => onChange({ name: e.target.value })} /></label>
    <label><span>Category *</span><input list="catalog-category-options" value={value.category} onChange={(e) => onChange({ category: e.target.value })} placeholder="Choose or type category" /></label>
    <strong className="wide">Search &amp; sharing (SEO)</strong>
    <label><span>Product URL slug</span><input maxLength={90} value={value.slug ?? ""} onChange={(e) => onChange({ slug: e.target.value })} placeholder="vitamin-c-face-wash" /></label>
    <label><span>SEO title</span><input maxLength={70} value={value.seoTitle ?? ""} onChange={(e) => onChange({ seoTitle: e.target.value })} placeholder="Defaults to the product name" /></label>
    <label className="wide"><span>SEO description</span><textarea maxLength={160} rows={2} value={value.seoDescription ?? ""} onChange={(e) => onChange({ seoDescription: e.target.value })} placeholder="Short description for search and link previews" /></label>
    {value.id > 0 && <small className="wide">URL preview: {productPath(value)}</small>}
    <label className="wide"><span>SEO keywords (optional)</span><input maxLength={255} value={value.seoKeywords ?? ""} onChange={(e) => onChange({ seoKeywords: e.target.value })} placeholder="Separate keywords with commas" /></label>
    <label className="wide"><span>Ingredients / combo contents</span><input value={value.subtitle} onChange={(e) => onChange({ subtitle: e.target.value })} /></label>
    <label className="wide"><span>Product description</span><textarea rows={3} maxLength={2000} value={value.description ?? ""} onChange={(e) => onChange({ description: e.target.value })} /></label>
    <label className="wide"><span>How to use</span><textarea rows={2} maxLength={1000} value={value.directions ?? ""} onChange={(e) => onChange({ directions: e.target.value })} /></label>
    <label className="wide"><span>Precautions</span><textarea rows={2} maxLength={1000} value={value.precautions ?? ""} onChange={(e) => onChange({ precautions: e.target.value })} /></label>
    <label><span>Selling price ₹ *</span><input type="number" min="0" value={value.price} onChange={(e) => onChange({ price: Number(e.target.value) })} /></label>
    <label><span>Purchase cost ₹ *</span><input type="number" min="0" step="0.01" value={value.purchaseCost} onChange={(e) => onChange({ purchaseCost: Number(e.target.value) })} /></label>
    <label><span>MRP ₹ (optional)</span><input type="number" min="0" value={value.oldPrice ?? ""} onChange={(e) => onChange({ oldPrice: e.target.value ? Number(e.target.value) : undefined })} /></label>
    <div className="catalog-discount-preview"><strong>Discount: {discount}%</strong><small>Calculated from MRP and selling price.</small></div>
    <label><span>Size</span><input value={value.size} onChange={(e) => onChange({ size: e.target.value })} placeholder="100 ml" /></label>
    <label><span>Concern / benefit</span><input value={value.concern} onChange={(e) => onChange({ concern: e.target.value })} /></label>
    <label><span>Pack type</span><select value={value.form} onChange={(e) => onChange({ form: e.target.value as Product["form"] })}><option value="pump">Pump bottle</option><option value="tube">Tube</option><option value="jar">Jar</option><option value="soap">Soap bar</option><option value="combo">Combo / bundle</option></select></label>
    <label><span>Badge</span><input value={value.badge ?? ""} onChange={(e) => onChange({ badge: e.target.value })} placeholder="New / Bestseller" /></label>
    <label><span>Card colour</span><input type="color" value={value.shade} onChange={(e) => onChange({ shade: e.target.value })} /></label>
    <label><span>Accent colour</span><input type="color" value={value.accent} onChange={(e) => onChange({ accent: e.target.value })} /></label>
    <label className="product-active"><input type="checkbox" checked={value.active !== false} onChange={(e) => onChange({ active: e.target.checked })} /><span>Active on website</span></label>
  </div>;
}

export default function CatalogAdminPage() {
  const [uploading, setUploading] = useState<Record<number, boolean>>({});
  const [uploadMessage, setUploadMessage] = useState<Record<number, string>>({});
  const [detailMessage, setDetailMessage] = useState<Record<number, string>>({});
  const [products, setProducts] = useState<AdminProduct[]>([]); const [catalog, setCatalog] = useState<CatalogState[]>([]); const [reviews, setReviews] = useState<Review[]>([]);
  const [drafts, setDrafts] = useState<Record<number, StockDraft>>({}); const [edits, setEdits] = useState<Record<number, AdminProduct>>({}); const [mediaFiles, setMediaFiles] = useState<Record<number, File[]>>({}); const [newProduct, setNewProduct] = useState(emptyProduct); const [message, setMessage] = useState("");
  const load = useCallback(async () => { const response = await fetch("/api/catalog?admin=1", { cache: "no-store" }); const data = await response.json() as { products?: AdminProduct[]; catalog?: CatalogState[]; reviews?: Review[]; error?: string }; if (!response.ok) { setMessage(data.error ?? "Unable to load catalog"); return null; } const nextProducts = data.products ?? []; setProducts(nextProducts.filter((product) => !isLegacyDemo(product))); setCatalog(data.catalog ?? []); setReviews(data.reviews ?? []); setDrafts((current) => Object.fromEntries((data.catalog ?? []).map((item) => [item.productId, current[item.productId] ?? { stock: String(item.stock), threshold: String(item.lowStockThreshold), type: "image", url: "" }]))); return nextProducts; }, []);
  useEffect(() => { void load(); }, [load]);
  const draft = (id: number) => drafts[id] ?? { stock: "0", threshold: "5", type: "image" as const, url: "" };
  const updateDraft = (id: number, patch: Partial<StockDraft>) => setDrafts((current) => ({ ...current, [id]: { ...(current[id] ?? { stock: "0", threshold: "5", type: "image", url: "" }), ...patch } }));
  const request = async (method: "POST" | "PATCH" | "DELETE", body: unknown) => { const response = await fetch("/api/catalog", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); const data = await response.json() as { error?: string }; if (!response.ok) throw new Error(data.error ?? "Unable to save"); };
  const create = async () => { try { await request("POST", { action: "product", product: newProduct }); setNewProduct(emptyProduct); setMessage("Product added. Stock starts at 0; add actual stock below."); await load(); } catch (e) { setMessage(e instanceof Error ? e.message : "Unable to add product"); } };
  const saveProduct = async (id: number) => { const edit = edits[id] ?? products.find((product) => product.id === id); if (!edit) return; try { await request("PATCH", { action: "product", product: edit }); const saved = (await load())?.find((product) => product.id === id); if (saved?.name !== edit.name.trim()) throw new Error("Could not verify the saved name. Your edits are still here; check the catalog before retrying."); setDetailMessage((current) => ({ ...current, [id]: `Saved: ${saved.name}` })); setEdits((current) => { if (current[id] !== edit) return current; const next = { ...current }; delete next[id]; return next; }); } catch (e) { setDetailMessage((current) => ({ ...current, [id]: e instanceof Error ? e.message : "Unable to update product" })); } };
  const saveStock = async (id: number) => { try { const d = draft(id); await request("PATCH", { productId: id, stock: d.stock, lowStockThreshold: d.threshold }); setMessage("Stock updated"); await load(); } catch (e) { setMessage(e instanceof Error ? e.message : "Unable to update stock"); } };
  const addMedia = async (id: number) => { try { const d = draft(id); await request("POST", { productId: id, type: d.type, url: d.url, alt: products.find((p) => p.id === id)?.name }); updateDraft(id, { url: "" }); setMessage("Product image/video added"); await load(); } catch (e) { setMessage(e instanceof Error ? e.message : "Unable to add media"); } };
  const uploadMediaFiles = async (id: number) => {
    const files = mediaFiles[id] ?? [];
    if (!files.length || uploading[id]) return;
    setUploading((current) => ({ ...current, [id]: true }));
    const failed: File[] = [];
    const errors: string[] = [];
    try {
      for (const file of files) {
        try {
          if (file.size > 5 * 1024 * 1024) throw new Error("File exceeds 5 MB");
          const form = new FormData();
          form.set("productId", String(id));
          form.set("alt", products.find((p) => p.id === id)?.name ?? "Product media");
          form.set("file", file);
          const response = await fetch("/api/catalog", { method: "POST", body: form });
          if (!response.ok) {
            const data = await response.json().catch(() => null) as { error?: string } | null;
            throw new Error(data?.error ?? `Upload failed (HTTP ${response.status})`);
          }
        } catch (error) {
          failed.push(file);
          errors.push(`${file.name}: ${error instanceof Error ? error.message : "Upload failed"}`);
        }
      }
      setMediaFiles((current) => ({ ...current, [id]: failed }));
      setUploadMessage((current) => ({ ...current, [id]: `${files.length - failed.length} uploaded.${errors.length ? ` ${errors.join(" • ")}` : ""}` }));
      await load();
    } finally {
      setUploading((current) => ({ ...current, [id]: false }));
    }
  };
  const removeMedia = async (id: number) => { await request("DELETE", { id }); await load(); };
  const moderate = async (id: number, status: "approved" | "rejected") => { await fetch("/api/reviews", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, status }) }); await load(); };

  return <main className="catalog-admin-page"><datalist id="catalog-category-options">{productCategoryNames.map((name) => <option value={name} key={name} />)}</datalist><header className="orders-header"><a href="/admin/homepage-cover">Edit homepage cover</a><div><a href="/" className="orders-logo">ALPHA QUEEN<span>products & content</span></a><p>Add/edit products, purchase costs, stock, images, videos and customer ratings.</p></div><div><a href="/admin/analytics">Analytics</a><a href="/admin/orders">Order desk</a><a href="/profit-calculator">Profit calculator</a><a href="/">View store</a></div></header>{message && <div className="catalog-message">{message}</div>}
    <section className="catalog-admin-shell"><div className="catalog-admin-title"><small>READY PRODUCT TEMPLATES</small><h1>Choose a product type</h1><p>Template fills the form as an inactive draft. Enter your final name, price and claims, then activate only when the product is ready.</p></div><div className="product-template-grid">{productTemplates.map((template) => <button key={template.label} onClick={() => { setNewProduct(template.product); setMessage(`${template.label} template loaded below. Complete details before activating.`); }}><b>{template.label}</b><span>{template.note}</span></button>)}</div><div className="catalog-admin-title new-product-title"><small>ADD NEW PRODUCT</small><h1>Create or edit the draft</h1><p>Fill the details, save it, then set actual stock and add image/video URLs.</p></div><article className="catalog-admin-card new-product-card"><ProductFields value={{ id: 0, ...newProduct }} onChange={(patch) => setNewProduct((current) => ({ ...current, ...patch }))} /><button className="save-product-button" onClick={() => void create()}>Add product</button></article>
      <div className="catalog-admin-title product-list-title"><small>EDIT PRODUCTS</small><h1>Products, stock & media</h1><p>Inactive products remain in admin and old orders, but disappear from the customer website.</p></div><div className="catalog-admin-grid">{products.map((product) => { const state = catalog.find((item) => item.productId === product.id); const d = draft(product.id); const edit = edits[product.id] ?? product; return <article className="catalog-admin-card" key={product.id}><div><small>PRODUCT #{product.id}</small><h2>{product.name}</h2><span>{product.active === false ? "Hidden" : "Live"} · {state?.reviewCount ?? 0} approved review(s) · {state?.media.length ?? 0} media</span></div><ProductFields value={edit} onChange={(patch) => setEdits((current) => ({ ...current, [product.id]: { ...(current[product.id] ?? product), ...patch } }))} /><button className="save-product-button" onClick={() => void saveProduct(product.id)}>Save product details</button>{detailMessage[product.id] && <p role="status">{detailMessage[product.id]}</p>}<div className="stock-editor"><label><span>Available stock</span><input type="number" min="0" value={d.stock} onChange={(e) => updateDraft(product.id, { stock: e.target.value })} /></label><label><span>Low-stock warning</span><input type="number" min="0" value={d.threshold} onChange={(e) => updateDraft(product.id, { threshold: e.target.value })} /></label><button onClick={() => void saveStock(product.id)}>Save stock</button></div><div className="file-media-editor"><label><span>Choose product images/videos (up to 5 MB each)</span><input type="file" multiple disabled={uploading[product.id]} accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" onChange={(e) => { const files = Array.from(e.target.files ?? []); setMediaFiles((current) => ({ ...current, [product.id]: files })); e.target.value = ""; }} /></label><button disabled={uploading[product.id] || !(mediaFiles[product.id]?.length)} onClick={() => void uploadMediaFiles(product.id)}>{uploading[product.id] ? "Uploading…" : `Upload files (${mediaFiles[product.id]?.length ?? 0})`}</button>{uploadMessage[product.id] && <p role="status">{uploadMessage[product.id]}</p>}</div><div className="media-editor"><select value={d.type} onChange={(e) => updateDraft(product.id, { type: e.target.value as "image" | "video" })}><option value="image">Image URL</option><option value="video">Video URL</option></select><input type="url" placeholder="Or paste image/video https:// link" value={d.url} onChange={(e) => updateDraft(product.id, { url: e.target.value })} /><button onClick={() => void addMedia(product.id)}>Add URL</button></div>{state?.media.map((media) => <div className="media-row" key={media.id}><a href={media.url} target="_blank" rel="noopener noreferrer">{media.type === "image" ? <img src={media.url} alt={media.alt || product.name} loading="lazy" /> : "Open video"}<span>{media.type === "image" ? "Open full photo" : ""}</span></a><button onClick={() => void removeMedia(media.id)}>Remove</button></div>)}</article>; })}</div>
      <div className="catalog-admin-title review-admin-title"><small>CUSTOMER REVIEWS</small><h1>Approve before publishing</h1><p>New reviews stay pending. Only approved reviews affect the public rating.</p></div><div className="review-admin-list">{reviews.length === 0 ? <p>No reviews submitted yet.</p> : reviews.map((review) => <article key={review.id}><div><b>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</b><span>{review.status}</span></div><h3>{review.title || "Customer review"}</h3><p>{review.text}</p><small>{review.customerName} · {products.find((p) => p.id === review.productId)?.name ?? `Product #${review.productId}`} · {new Date(review.createdAt).toLocaleString("en-IN")}</small>{review.mediaUrl && <a href={review.mediaUrl} target="_blank" rel="noreferrer">View review media</a>}<footer><button onClick={() => void moderate(review.id, "approved")}>Approve</button><button onClick={() => void moderate(review.id, "rejected")}>Reject</button></footer></article>)}</div></section></main>;
}
