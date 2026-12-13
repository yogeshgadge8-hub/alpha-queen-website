import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { allocateComboPreview } from "../lib/combo-invoice-preview.ts";

// Illustrative checkout prices only. Never connects to a database or issues an invoice.
const products = [
  [2, "Vitamin C Face Wash", 299], [3, "Herbal Premium Hair Oil", 499],
  [7, "Moisturizing Lotion", 349], [8, "Skin Up Face Serum", 599],
  [9, "De Pigment Face Serum", 599], [10, "Multani Mitti Soap (Pack of 3)", 299],
  [11, "Fermented Rice Water Shampoo", 499], [12, "SPF 50 Sunscreen Lotion", 449],
];
const combos = [
  [13, "De Pigment Skincare Combo", 1599, [9, 7, 12, 2]],
  [14, "Skin Up Skincare Combo", 1599, [8, 7, 12, 2]],
  [15, "Hair Oil + Shampoo Combo", 899, [3, 11]],
];
let fixture;
globalThis.gstSampleDb = { query: async () => [[fixture]] };
registerHooks({ resolve(specifier, context, next) {
  if (specifier === "@/db/admin-auth") return { url: "data:text/javascript,export const currentAdmin=async()=>true", shortCircuit: true };
  if (specifier === "@/db/mysql") return { url: "data:text/javascript,export const database=()=>globalThis.gstSampleDb;export const ensureSchema=async()=>{}", shortCircuit: true };
  if (specifier === "@/lib/gst-invoice-calculation") return next(new URL("../lib/gst-invoice-calculation.ts", import.meta.url).href, context);
  if (specifier === "@/lib/combo-invoice-preview") return next(new URL("../lib/combo-invoice-preview.ts", import.meta.url).href, context);
  if (specifier === "@/lib/sales-report") return next(new URL("../lib/sales-report.ts", import.meta.url).href, context);
  return next(specifier, context);
} });
const { POST } = await import("../app/api/admin/gst-invoice/route.ts");
const output = new URL("../output/gst-bill-samples/", import.meta.url);
await mkdir(output, { recursive: true });
const index = [];
for (const [id, name, total, parts] of [...products, ...combos]) {
  const members = parts ? parts.map(member => products.find(p => p[0] === member)) : [[id, name, total]];
  const allocations = allocateComboPreview(total * 100, members.map(p => p[2] * 100));
  const regularTotal = members.reduce((sum, [, , price]) => sum + price * 100, 0);
  const discount = regularTotal - total * 100;
  const money = paise => `₹${(paise / 100).toFixed(2)}`;
  assert.ok(discount >= 0);
  const items = members.map(([sku, title], i) => ({ id: String(sku), name: title, qty: 1, price: allocations[i] / 100 }));
  assert.equal(allocations.reduce((a, b) => a + b, 0), total * 100);
  fixture = { id: `AQ-SAMPLE-${id}`, payment_status: "paid", status: "confirmed",
    customer_name: "Sample Customer", state: "Maharashtra", city: "Pune",
    address_line1: "Sample delivery address", total, shipping: 0, items_json: JSON.stringify(items) };
  const response = await POST(new Request("https://example.test/api/admin/gst-invoice", {
    method: "POST", headers: { "sec-fetch-site": "same-origin" },
    body: new URLSearchParams({ orderId: fixture.id, mode: "preview" }),
  }));
  assert.equal(response.status, 200);
  let html = (await response.text())
    .replace("GST breakdown preview", "Sample bill — not for issue")
    .replace(/<p><b>Preview only.*?<\/p>/, `<p><b>SAMPLE ONLY — NOT A TAX INVOICE</b><br>${name}. Illustrative prices and supplier tax codes; no invoice number issued.${parts ? " Component amounts are allocated for display only. This does not establish the GST treatment of the bundle." : ""}</p>`)
    .replace(/<p><b>Sold by:[^<]*<\/b>[\s\S]*?<\/p>/, "<p><b>Sold by: ALPHA QUEEN</b><br>Sample seller details</p>");
  if (parts) {
    let row = 0;
    html = html.replace(/<small>HSN \d+<\/small>/g, match => {
      const listPrice = members[row][2] * 100;
      const salePrice = allocations[row++];
      return `${match}<small>Regular ${money(listPrice)} · Off ${money(listPrice - salePrice)}</small>`;
    }).replace('<dl class="totals">', `<dl class="totals"><div><dt>Regular total</dt><dd>${money(regularTotal)}</dd></div><div><dt>Combo discount</dt><dd>−${money(discount)}</dd></div>`);
    assert.equal(row, parts.length);
    assert.ok(html.includes(`<dt>Combo discount</dt><dd>−${money(discount)}</dd>`));
  }
  assert.ok(html.includes(`<dt>Paid total</dt><dd>₹${total.toFixed(2)}</dd>`));
  assert.equal((html.match(/<tr><td>/g) ?? []).length, members.length);
  await writeFile(new URL(`sample-${id}.html`, output), html);
  index.push(`<li><a href="sample-${id}.html">${name}</a> — ₹${total}, ${members.length} invoice line(s)</li>`);
}
await writeFile(new URL("index.html", output), `<!doctype html><html lang="en"><meta charset="utf-8"><title>Alpha Queen sample bills</title><style>body{max-width:46rem;margin:2rem auto;padding:0 1rem;font:16px/1.65 system-ui,sans-serif;color:#202822}a{color:#17563b}</style><h1>Alpha Queen · Sample bills</h1><p>8 individual products and 3 combos. Illustrative prices and tax codes. No invoices issued. Open any sample to print on 4 × 6 inch paper.</p><ol>${index.join("")}</ol></html>`);
console.log(`Generated ${index.length} samples and verified row counts and totals.`);
