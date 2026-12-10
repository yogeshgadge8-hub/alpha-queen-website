import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { quotationGst } from "../lib/gst-invoice-calculation.ts";

// Route integration with a controlled stand-in for MySQL. No production records are touched.
let sequence = 0;
const snapshots = new Map();
const order = {
  id: "AQ-TEST-000001", source: "website", payment_status: "paid", status: "confirmed",
  state: "Maharashtra", customer_name: "Test customer", city: "Pune", pincode: "410504",
  address_line1: "Test address", total: 299, shipping: 0,
  items_json: JSON.stringify([{ id: "2", name: "Vitamin C Face Wash", qty: 1, price: 299 }]),
};
globalThis.invoiceTestDb = {
  query: async (_sql, args) => [args?.[0] === order.id ? [order] : []],
  getConnection: async () => ({
    beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {},
    async query(sql, [key]) {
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
  return next(specifier, context);
} });
Object.assign(process.env, {
  GST_INVOICE_ISSUE_ENABLED: "true",
  GST_INVOICE_SELLER: "Test Seller", GST_INVOICE_ADDRESS: "Test address",
  GST_INVOICE_GSTIN: "27AAAAAAAAAAAAA", GST_INVOICE_APPROVED_SALES_TAX: JSON.stringify(quotationGst),
});
const { POST } = await import("../app/api/admin/gst-invoice/route.ts");
const print = (id, mode = "") => POST(new Request("https://example.test/api/admin/gst-invoice", {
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
assert.match(html, /HSN 33049190/);
assert.match(html, /Taxable: ₹253\.39/);
assert.match(html, /Paid total: ₹299\.00/);
order.total = 399;
const second = await print(order.id);
assert.equal(second.status, 200);
assert.equal(await second.text(), html);
assert.equal(sequence, 1);
assert.equal(snapshots.size, 1);
assert.match(JSON.parse(snapshots.get(order.id)).number, /^AQ\d{4}-00000001$/);
assert.equal((await print("AQ-TEST-000002")).status, 409);
console.log("Invoice issue/reprint passed with simulated DB: same invoice number and frozen amounts; no duplicate invoice.");
