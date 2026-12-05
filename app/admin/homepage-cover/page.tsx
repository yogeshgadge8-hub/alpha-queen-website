import { requireAdmin } from "@/db/admin-auth";
import { publicCatalogSnapshot } from "@/db/catalog-state";
import { getHomepageCover } from "@/db/homepage-cover";

export const dynamic = "force-dynamic";
export const metadata = { title: "Homepage cover | Alpha Queen Admin", robots: { index: false, follow: false } };

export default async function HomepageCover({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  await requireAdmin("/admin/homepage-cover");
  const [{ products, catalog }, cover, query] = await Promise.all([publicCatalogSnapshot(), getHomepageCover(), searchParams]);
  const presets = [2, 8, 10, null].map((id) => catalog.find((entry) => entry.productId === id)?.media.find((photo) => photo.type === "image")?.id ?? null);
  const fields = ["Cover photo 1", "Cover photo 2 (optional)", "Cover photo 3 (optional)", "Cover photo 4 (optional)"];
  return <main className="admin-auth-page"><section className="admin-auth-card">
    <a className="orders-logo" href="/admin/catalog">ALPHA QUEEN<span>catalog</span></a>
    <h1>Homepage cover</h1>
    <p>Choose the first photos shown on the homepage. The other active products with photos will rotate in automatically. Select only one opening photo to show one at a time. Each photo links to its product.</p>
    {query.result === "saved" && <p role="status">Homepage cover saved.</p>}
    {query.result === "error" && <p role="alert">Could not save. Choose at least one available product photo and retry.</p>}
    <form action="/api/admin/homepage-cover" method="post">
      {fields.map((label, i) => <label key={label}><span>{label}</span>
        <select name={`slide${i}`} defaultValue={(cover ?? presets)[i] ?? ""}>
          <option value="">Do not show</option>
          {products.map((product) => {
            const images = catalog.find((row) => row.productId === product.id)?.media.filter((m) => m.type === "image") ?? [];
            return images.length ? <optgroup key={product.id} label={product.name}>{images.map((image, n) =>
              <option key={image.id} value={image.id}>Photo {n + 1}{image.alt ? ` — ${image.alt}` : ""}</option>)}</optgroup> : null;
          })}
        </select>
      </label>)}
      <button className="primary">Save homepage cover</button>
    </form>
    <a href="/" className="auth-back">Open storefront →</a>
  </section></main>;
}
