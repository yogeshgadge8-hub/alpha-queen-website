import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { canIssueGstInvoice } from "../lib/gst-invoice-calculation.ts";

// Route integration with a controlled stand-in for MySQL. No production records are touched.
let sequence = 0;
const snapshots = new Map();
const order = {
  id: "AQ-TEST-000001", source: "website", payment_status: "paid", status: "confirmed",
  state: "Maharashtra", customer_name: "Test customer", city: "Pune", pincode: "410504",
  address_line1: "Test address", total: 499, shipping: 0,
  items_json: JSON.stringify([{ id: "3", name: "Alpha Queen Hair Oil | Long listing description", qty: 1, price: 499 }]),
};
globalThis.invoiceTestDb = {
  query: async (sql, args) => sql.includes("FROM gst_invoices i LEFT JOIN")
    ? [[...snapshots.entries()].flatMap(([order_id, snapshot], index) => {
      const inv = JSON.parse(snapshot);
      return inv.date.startsWith(args[0]) ? [{order_id, snapshot, invoice_number:inv.number,status:index===0?"cancelled":"confirmed"}] : [];
    })]
    : sql.includes("FROM store_products")
    ? [[{ id: 3, name: "Hair Oil", price: 499, old_price: 549 }, { id: 11, name: "Shampoo", price: 499 },
      { id: 10, name: "Multani Mitti Soap Pack of 3", price: 299, old_price: 360 },
      { id: 2, name: "Face Wash", price: 299 }, { id: 7, name: "Moisturizing Lotion", price: 349 },
      { id: 8, name: "Skin Up Serum", price: 599 }, { id: 9, name: "De Pigment Serum", price: 599 },
      { id: 12, name: "Sunscreen", price: 449 }].filter(row => args.includes(row.id))]
    : [args?.[0] === order.id ? [order] : []],
  getConnection: async () => ({
    beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {},
    async query(sql, [key]) {
      if (sql.includes("FROM store_products")) return globalThis.invoiceTestDb.query(sql, arguments[1]);
      if (sql.includes("FROM orders")) return [[order].filter(o => o.id === key)];
      if (sql.includes("SELECT snapshot")) return [snapshots.has(key) ? [{ snapshot: snapshots.get(key) }] : []];
      if (sql.includes("SELECT last_number")) return [[{ last_number: sequence }]];
      throw Error(sql);
    },
    async execute(sql, args) {
      if (sql.includes("gst_invoice_sequence")) sequence++;
      else if (sql.includes("INSERT INTO gst_invoices")) snapshots.set(args[0], args[2]);
      else throw Error(sql);
    },
  }),
};
registerHooks({ resolve(specifier, context, next) {
  if (specifier === "@/db/admin-auth") return { url: "data:text/javascript,export const currentAdmin=async()=>true", shortCircuit: true };
  if (specifier === "@/db/mysql") return { url: "data:text/javascript,export const database=()=>globalThis.invoiceTestDb;export const ensureSchema=async()=>{}", shortCircuit: true };
  if (specifier === "@/lib/gst-invoice-calculation") return next(new URL("../lib/gst-invoice-calculation.ts", import.meta.url).href, context);
  if (specifier === "@/lib/combo-invoice-preview") return next(new URL("../lib/combo-invoice-preview.ts", import.meta.url).href, context);
  if (specifier === "@/lib/sales-report") return next(new URL("../lib/sales-report.ts", import.meta.url).href, context);
  return next(specifier, context);
} });
const socketPath = process.env.INVOICE_TEST_MYSQL_SOCKET;
let pool;
if (socketPath) {
  // Only use an isolated local instance, never the application's connection settings.
  assert.match(socketPath, /^\/tmp\/aq-gst-mysql\.[A-Za-z0-9]+\/mysql\.sock$/);
  const { createPool } = await import("mysql2/promise");
  pool = createPool({ socketPath, user: "root", connectionLimit: 1 });
  const schema = `invoice_test_${process.pid}`;
  await pool.query(`CREATE DATABASE \`${schema}\``);
  await pool.query(`USE \`${schema}\``);
  await pool.query("CREATE TABLE orders (id VARCHAR(40) PRIMARY KEY, source VARCHAR(20), payment_status VARCHAR(20), status VARCHAR(20), state VARCHAR(60), customer_name VARCHAR(100), city VARCHAR(100), pincode VARCHAR(10), address_line1 VARCHAR(255), total DECIMAL(10,2), shipping DECIMAL(10,2), items_json LONGTEXT) ENGINE=InnoDB");
  await pool.query("INSERT INTO orders SET ?", order);
  globalThis.invoiceTestDb = pool;
}
try {
Object.assign(process.env, {
  GST_INVOICE_ISSUE_ENABLED: "true",
  GST_INVOICE_SELLER: "Test Seller", GST_INVOICE_ADDRESS: "Test address",
  GST_INVOICE_GSTIN: "27AAAAAAAAAAAAA",
});
const { GET, POST } = await import("../app/api/admin/gst-invoice/route.ts");
const print = (id, mode = "issue") => POST(new Request("https://example.test/api/admin/gst-invoice", {
  method: "POST", headers: { "sec-fetch-site": "same-origin" }, body: new URLSearchParams({ orderId: id, mode }),
}));
const preview = await print(order.id, "preview");
assert.equal(preview.status, 200);
assert.match(await preview.text(), /No invoice number was issued/);
assert.equal(sequence, 0);
assert.equal(snapshots.size, 0);
const first = await print(order.id);
assert.equal(first.status, 200);
const html = await first.text();
assert.match(html, /@page\{size:4in 6in/);
assert.match(html, /HSN 33059011/);
assert.match(html, /<b>Herbal Premium Hair Oil 110 ml<\/b>/);
assert.doesNotMatch(html, /Long listing description/);
assert.match(html, /<dt>Taxable<\/dt><dd>₹475\.24<\/dd>/);
assert.match(html, /<dt>Paid total<\/dt><dd>₹499\.00<\/dd>/);
order.total = 399;
if (pool) await pool.execute("UPDATE orders SET total = 399 WHERE id = ?", [order.id]);
const second = await print(order.id);
assert.equal(second.status, 200);
assert.equal(await second.text(), html);
if (pool) {
  const [records] = await pool.query("SELECT order_id, invoice_number, snapshot FROM gst_invoices");
  const [numbers] = await pool.query("SELECT last_number FROM gst_invoice_sequence");
  assert.equal(records.length, 1);
  assert.deepEqual(numbers.map(r => r.last_number), [1]);
  assert.equal(records[0].order_id, order.id);
  assert.equal(records[0].invoice_number, JSON.parse(records[0].snapshot).number);
  assert.match(records[0].invoice_number, /^AQ\d{4}-00000001$/);
  console.log(`Stored and reprinted MySQL invoice: ${records[0].invoice_number}`);
} else {
  assert.equal(sequence, 1);
  assert.equal(snapshots.size, 1);
  assert.match(JSON.parse(snapshots.get(order.id)).number, /^AQ\d{4}-00000001$/);
}
assert.equal((await print("AQ-TEST-000002")).status, 409);
assert.equal((await print(order.id, "")).status, 400);
const eligible = { source: "website", paymentStatus: "paid", status: "confirmed", state: "Maharashtra", shipping: 0 };
assert.equal(canIssueGstInvoice({ ...eligible, items: [{ id: "11" }] }), true);
assert.equal(canIssueGstInvoice({ ...eligible, items: [{ id: "2" }] }), true);
for (const id of ["7", "8", "9", "10", "12"]) assert.equal(canIssueGstInvoice({ ...eligible, items: [{ id }] }), true);
for (const id of ["13", "14", "15"]) assert.equal(canIssueGstInvoice({ ...eligible, items: [{ id }] }), true);
assert.equal(canIssueGstInvoice({ ...eligible, items: [{ id: "toString" }] }), false);
assert.equal(canIssueGstInvoice({ ...eligible, shipping: 75, items: [{ id: "3" }] }), false);
if (!pool) {
  order.id = "AQ-COMBO-000015";
  order.total = 899;
  order.items_json = JSON.stringify([{ id: "15", name: "Hair Care Combo", qty: 1, price: 899 }]);
  const combo = await print(order.id, "preview");
  assert.equal(combo.status, 200);
  const comboHtml = await combo.text();
  assert.match(comboHtml, /HSN 33059011/);
  assert.match(comboHtml, /HSN 33051090/);
  assert.match(comboHtml, /MRP ₹549\.00 · Selling ₹499\.00 · Discount ₹49\.50 · Final ₹449\.50/);
  assert.match(comboHtml, /<dt>Discount<\/dt><dd>−₹99\.00<\/dd>/);
  assert.match(comboHtml, /<dt>Paid total<\/dt><dd>₹899\.00<\/dd>/);
  assert.match(comboHtml, /<dt>Total GST<\/dt><dd>₹42\.81<\/dd>/);
  assert.match(comboHtml, /<dt>Taxable<\/dt><dd>₹856\.19<\/dd>/);
  const comboInvoice = await print(order.id);
  assert.equal(comboInvoice.status, 200);
  const invoiceHtml = await comboInvoice.text();
  assert.match(invoiceHtml, /<h2>Tax Invoice<\/h2>/);
  assert.match(invoiceHtml, /<dt>Total GST<\/dt><dd>₹42\.81<\/dd>/);
  assert.match(invoiceHtml, /HSN 33059011/);
  assert.match(invoiceHtml, /HSN 33051090/);
  assert.match(invoiceHtml, /<dt>Discount<\/dt><dd>−₹99\.00<\/dd>/);
  assert.match(invoiceHtml, /class="price-detail"><td colspan="5">/);
  assert.match(invoiceHtml, /Please share your valuable feedback on /);
  assert.match(invoiceHtml, /@page\{size:4in 6in;margin:5mm 4mm 6mm\}/);
  if (process.env.INVOICE_LAYOUT_SAMPLE === "1") {
    const { mkdir, writeFile } = await import("node:fs/promises");
    const output = new URL("../output/gst-bill-samples/", import.meta.url);
    await mkdir(output, { recursive: true });
    const sample = invoiceHtml.replaceAll("Test Seller", "ALPHA QUEEN")
      .replace("<h2>Tax Invoice</h2>", "<h2>Sample · Layout preview only</h2>")
      .replace(/<b>Invoice:<\/b>[^<]*/, "<b>Invoice:</b> SAMPLE — not issued")
      .replace("27AAAAAAAAAAAAA", "SAMPLE ONLY");
    await writeFile(new URL("hair-care-invoice-layout-preview.html", output), sample);
  }
  assert.equal(await (await print(order.id)).text(), invoiceHtml);
  assert.equal(snapshots.size, 2);
  const sequenceBeforeBundle = sequence;
  const bundleMonth = JSON.parse(snapshots.get(order.id)).date.slice(0,7);
  const bundle = await GET(new Request(`https://example.test/api/admin/gst-invoice?month=${bundleMonth}`));
  assert.equal(bundle.status,200);
  const bundleHtml = await bundle.text();
  assert.equal((bundleHtml.match(/<main class="gst-invoice">/g) ?? []).length,2);
  assert.match(bundleHtml,/CANCELLED - Archive copy/);
  assert.match(bundleHtml,/Print \/ Save as PDF/);
  assert.equal(sequence,sequenceBeforeBundle);
  assert.equal(snapshots.size,2);
  for (const [sku, name] of [["13", "De Pigment Skincare Combo"], ["14", "Skin Up Skincare Combo"]]) {
    order.id = `AQ-COMBO-0000${sku}`;
    order.total = 1599;
    order.items_json = JSON.stringify([{ id: sku, name, qty: 1, price: 1599 }]);
    const skinCombo = await print(order.id, "preview");
    assert.equal(skinCombo.status, 200);
    const skinHtml = await skinCombo.text();
    assert.equal((skinHtml.match(/<td>18%<\/td>/g) ?? []).length, 4);
    assert.match(skinHtml, /<dt>Discount<\/dt><dd>−₹97\.00<\/dd>/);
    assert.match(skinHtml, /<dt>Taxable<\/dt><dd>₹1355\.08<\/dd>/);
    assert.match(skinHtml, /<dt>Total GST<\/dt><dd>₹243\.92<\/dd>/);
    assert.match(skinHtml, /<dt>Paid total<\/dt><dd>₹1599\.00<\/dd>/);
    const issued = await print(order.id);
    assert.equal(issued.status, 200);
    const issuedHtml = await issued.text();
    assert.match(issuedHtml, /<h2>Tax Invoice<\/h2>/);
    assert.match(issuedHtml, /<dt>Total GST<\/dt><dd>₹243\.92<\/dd>/);
    assert.match(issuedHtml, /<dt>Paid total<\/dt><dd>₹1599\.00<\/dd>/);
    assert.equal(await (await print(order.id)).text(), issuedHtml);
  }
  order.id = "AQ-FACE-000002";
  order.total = 299;
  order.items_json = JSON.stringify([{ id: "2", name: "Vitamin C Face Wash", qty: 1, price: 299 }]);
  const face = await print(order.id);
  assert.equal(face.status, 200);
  const faceHtml = await face.text();
  assert.match(faceHtml, /HSN 340130<\/small>/);
  assert.doesNotMatch(faceHtml, /33049190/);
  assert.match(faceHtml, /<dt>Total GST<\/dt><dd>₹45\.61<\/dd>/);
  assert.match(faceHtml, /<dt>Paid total<\/dt><dd>₹299\.00<\/dd>/);
  assert.equal(await (await print(order.id)).text(), faceHtml);
  order.id = "AQ-SOAP-000010";
  order.items_json = JSON.stringify([{ id: "10", name: "Multani Mitti Soap Pack of 3", qty: 1, price: 299 }]);
  const soap = await print(order.id);
  assert.equal(soap.status, 200);
  const soapHtml = await soap.text();
  assert.match(soapHtml, /HSN 34011110/);
  assert.match(soapHtml, /<dt>Total GST<\/dt><dd>₹14\.24<\/dd>/);
  assert.match(soapHtml, /<dt>Paid total<\/dt><dd>₹299\.00<\/dd>/);
  assert.equal(await (await print(order.id)).text(), soapHtml);
  for (const [sku, name, price, hsn, gst] of [
    ["8", "Skin Up Face Serum", 599, "33049910", "91.37"],
    ["9", "De Pigment Face Serum", 599, "33049910", "91.37"],
    ["12", "SPF 50 Sunscreen Lotion", 449, "33049930", "68.49"],
  ]) {
    order.id = `AQ-SKIN-0000${sku}`;
    order.total = price;
    order.items_json = JSON.stringify([{ id: sku, name, qty: 1, price }]);
    const skin = await print(order.id);
    assert.equal(skin.status, 200);
    const skinHtml = await skin.text();
    assert.ok(skinHtml.includes(`HSN ${hsn}</small>`));
    assert.ok(skinHtml.includes(`<dt>Total GST</dt><dd>₹${gst}</dd>`));
    assert.ok(skinHtml.includes(`<dt>Paid total</dt><dd>₹${price.toFixed(2)}</dd>`));
    assert.equal(await (await print(order.id)).text(), skinHtml);
  }
  order.id = "AQ-HAIR-BATH-000016";
  order.total = 1111;
  order.items_json = JSON.stringify([{ id: "16", name: "Hair & Bath Value Combo", qty: 1, price: 1111 }]);
  const hairBath = await print(order.id);
  assert.equal(hairBath.status, 200);
  const hairBathHtml = await hairBath.text();
  for (const hsn of ["33051090", "33059011", "34011110"]) assert.ok(hairBathHtml.includes("HSN " + hsn));
  assert.equal((hairBathHtml.split("<td>5%</td>").length - 1), 3);
  for (const [label, value] of [["Before discount", "₹1297.00"], ["Discount", "−₹186.00"], ["Taxable", "₹1058.10"], ["Total GST", "₹52.90"], ["Paid total", "₹1111.00"]]) {
    assert.ok(hairBathHtml.includes(`<dt>${label}</dt><dd>${value}</dd>`), label);
  }
  assert.equal(await (await print(order.id)).text(), hairBathHtml);
  const batch = (ids) => POST(new Request("https://example.test/api/admin/gst-invoice", {
    method: "POST", headers: { "sec-fetch-site": "same-origin" },
    body: new URLSearchParams([["mode", "batch"], ...ids.map(id => ["orderIds", id])]),
  }));
  const countBeforeBatch = snapshots.size;
  const combined = await batch(["AQ-TEST-000001", "AQ-FACE-000002", "AQ-FACE-000002", "AQ-MISSING-0000"]);
  assert.equal(combined.status, 200);
  const combinedHtml = await combined.text();
  assert.match(combinedHtml, /2 ready · 1 skipped/);
  assert.equal((combinedHtml.match(/<main class="gst-invoice">/g) ?? []).length, 2);
  assert.match(combinedHtml, /Print all invoices/);
  assert.match(combinedHtml, /AQ-MISSING-0000/);
  assert.equal(snapshots.size, countBeforeBatch);
  assert.equal((await batch([])).status, 400);
}
console.log(`Invoice issue/reprint passed with ${pool ? "real MySQL" : "simulated DB"}: same invoice number and frozen amounts; no duplicate invoice.`);
} finally {
  await pool?.end();
}
