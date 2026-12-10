import type { RowDataPacket } from "mysql2/promise";
import { currentAdmin } from "@/db/admin-auth";
import { database, ensureSchema } from "@/db/mysql";
import { calculateGstInvoice, quotationGst, type SaleTax } from "@/lib/gst-invoice-calculation";

type Invoice = ReturnType<typeof calculateGstInvoice> & {
  number: string; date: string; orderId: string; customer: string; address: string;
  place: string; seller: string; gstin: string; sellerAddress: string;
};
const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (ch) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
const amount = (paise: number) => (paise / 100).toFixed(2);
const shortNames: Readonly<Record<string, string | undefined>> = {
  "2": "Vitamin C Face Wash",
  "3": "Herbal Premium Hair Oil 110 ml",
  "7": "Moisturizing Lotion 100 ml",
  "8": "Skin Up Face Serum 30 ml",
  "9": "De Pigment Face Serum 30 ml",
  "10": "Multani Mitti Soap · 3 × 100 g",
  "11": "Fermented Rice Water Shampoo 300 ml",
  "12": "SPF 50 Sunscreen Lotion 100 ml",
};
function render(inv: Invoice, preview = false) {
  const e = escape, t = inv.totals;
  const rows = inv.lines.map(l => `<tr><td><b>${e(shortNames[l.id] ?? l.name)}</b><small>HSN ${e(l.hsn)}</small></td><td>${l.qty}</td><td>${amount(l.taxable)}</td><td>${amount(l.cgst + l.sgst + l.igst)}<small>${l.rate}%</small></td><td>${amount(l.gross)}</td></tr>`).join("");
  const totals = [["Taxable", t.taxable], ["CGST", t.cgst], ["SGST", t.sgst], ["IGST", t.igst],
    ["Total GST", t.cgst + t.sgst + t.igst], ["Paid total", t.gross]]
    .map(([label, value], i) => `<div class="${i === 5 ? "paid" : i === 4 ? "total-gst" : ""}"><dt>${label}</dt><dd>₹${amount(Number(value))}</dd></div>`).join("");
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><title>${e(inv.number)}</title>
  <style>
    @page{size:100mm 180mm;margin:5mm}
    body{font:9pt/1.25 Arial,sans-serif;margin:0;color:#111;font-variant-numeric:tabular-nums}
    @media screen{body{max-width:90mm;margin:5mm auto;padding:0 5mm}}
    header{padding-bottom:2mm;border-bottom:1px solid #222}h1,h2{margin:0}h1{font-size:15pt}h2{font-size:10pt}
    p{margin:2.5mm 0;overflow-wrap:anywhere}
    table{width:100%;border-collapse:collapse;table-layout:fixed}
    td,th{padding:1.5mm .7mm;border-bottom:1px solid #aaa;text-align:right;vertical-align:top}
    td:first-child,th:first-child{text-align:left;overflow-wrap:anywhere}
    td:not(:first-child),th:not(:first-child){white-space:nowrap}
    tr,.totals{break-inside:avoid}td small{display:block;margin-top:.5mm}
    .totals{width:52mm;max-width:100%;margin:2.5mm 0 0 auto}
    .totals div{display:grid;grid-template-columns:1fr auto;gap:2mm;padding:.5mm .7mm}
    dd{margin:0;text-align:right;white-space:nowrap}.total-gst,.paid{font-weight:bold}
    .totals .paid{border-top:1px solid #222;margin-top:.7mm;padding-top:1mm}
    @media print{button{display:none}}
  </style>
  <header><h1>${e(inv.seller)}</h1><h2>${preview ? "GST breakdown preview" : "Tax Invoice"}</h2></header>
  ${preview ? "<p><b>Preview only — not a GST tax invoice.</b> Rates are taken from the supplier quotation for review. No invoice number was issued.</p>" : ""}
  <p><b>Sold by</b><br>${e(inv.sellerAddress)}<br>GSTIN: ${e(inv.gstin)}</p>
  <p><b>Invoice:</b> ${e(inv.number)} · ${e(inv.date)}<br>Order: ${e(inv.orderId)}</p>
  <p><b>Bill to / Ship to</b><br>${e(inv.customer)}<br>${e(inv.address)}<br>Place of supply: ${e(inv.place)}</p>
  <table><colgroup><col style="width:41%"><col style="width:9%"><col style="width:17%"><col style="width:16%"><col style="width:17%"></colgroup><thead><tr><th>Product</th><th>Qty</th><th>Taxable</th><th>GST</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
  <dl class="totals">${totals}</dl>
  ${preview ? "" : "<p>Reverse charge: No</p>"}<button onclick="window.print()">${preview ? "Print preview" : "Print invoice"}</button></html>`,
  { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") !== "same-origin" || !(await currentAdmin())) {
    return new Response("Admin access required.", { status: 403 });
  }
  const data = await request.formData();
  const id = String(data.get("orderId") ?? "");
  if (!/^AQ-[A-Z0-9-]{6,37}$/i.test(id)) return new Response("Invalid order.", { status: 400 });
  if (data.get("mode") === "preview") {
    try {
      await ensureSchema();
      const [rows] = await database().query<RowDataPacket[]>("SELECT * FROM orders WHERE id = ?", [id]);
      const o = rows[0];
      if (!o || o.payment_status !== "paid" || o.status === "cancelled") {
        return new Response("A paid, non-cancelled order is required.", {status: 409});
      }
      if (!/^[A-Za-z][A-Za-z &-]+$/.test(String(o.state).trim())) {
        return new Response("Verify the delivery state first.", {status: 409});
      }
      const local = String(o.state).trim().toLowerCase() === "maharashtra";
      const tax = calculateGstInvoice({ items: JSON.parse(o.items_json), total: Number(o.total),
        shipping: Number(o.shipping), interstate: !local }, quotationGst);
      return render({ ...tax, number: "PREVIEW", orderId: id, date: "Not issued", customer: o.customer_name,
        place: o.state, seller: "ALPHA QUEEN", gstin: "27DXPPG1221Q1Z2",
        sellerAddress: "402, B Wing, 4th Floor, Parvati Residency, Manjarwadi Road, Narayangaon, Warulwadi, Pune, Maharashtra 410504",
        address: [o.address_line1,o.address_line2,o.landmark,o.city,o.state,o.pincode].filter(Boolean).join(", ") }, true);
    } catch {
      return new Response("Preview unavailable for this order. Check that each item has a quotation HSN and that order totals match.", {status: 409});
    }
  }
  const seller = process.env.GST_INVOICE_SELLER?.trim();
  const sellerAddress = process.env.GST_INVOICE_ADDRESS?.trim();
  const gstin = process.env.GST_INVOICE_GSTIN?.trim();
  const taxConfig = process.env.GST_INVOICE_APPROVED_SALES_TAX;
  if (process.env.GST_INVOICE_ISSUE_ENABLED !== "true" ||
      !seller || !sellerAddress || !gstin || !/^27[A-Z0-9]{13}$/.test(gstin) || !taxConfig) {
    return new Response("GST invoice issuance is disabled until seller details and sale tax codes are configured.", { status: 409 });
  }
  await ensureSchema();
  const db = database();
  await db.query(`CREATE TABLE IF NOT EXISTS gst_invoice_sequence (
    fiscal_year CHAR(4) PRIMARY KEY, last_number INT UNSIGNED NOT NULL
  ) ENGINE=InnoDB`);
  await db.query(`CREATE TABLE IF NOT EXISTS gst_invoices (
    order_id VARCHAR(40) PRIMARY KEY, invoice_number VARCHAR(16) NOT NULL UNIQUE,
    snapshot LONGTEXT NOT NULL
  ) ENGINE=InnoDB`);
  const c = await db.getConnection();
  try {
    await c.beginTransaction();
    const [orders] = await c.query<RowDataPacket[]>("SELECT * FROM orders WHERE id = ? FOR UPDATE", [id]);
    const o = orders[0];
    const [existing] = await c.query<RowDataPacket[]>("SELECT snapshot FROM gst_invoices WHERE order_id = ?", [id]);
    if (existing[0]) { await c.commit(); return render(JSON.parse(existing[0].snapshot)); }
    if (!o || o.source !== "website" || o.payment_status !== "paid" ||
        !["confirmed", "packed", "shipped", "delivered"].includes(o.status)) {
      throw new Error("Only confirmed paid website orders can be invoiced.");
    }
    const state = String(o.state).trim();
    if (!/^[A-Za-z][A-Za-z &-]+$/.test(state)) throw new Error("Verify the delivery state before invoicing.");
    // Keep issuance conservative: interstate and alternate billing/place-of-supply need verified state codes.
    if (state.toLowerCase() !== "maharashtra") throw new Error("Interstate issuance requires verified place-of-supply details.");
    const tax = calculateGstInvoice({ items: JSON.parse(o.items_json), total: Number(o.total),
      shipping: Number(o.shipping), interstate: false }, JSON.parse(taxConfig) as Record<string, SaleTax>);
    const dateParts = new Intl.DateTimeFormat("en-IN", {timeZone:"Asia/Kolkata", year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
    const part = (type: Intl.DateTimeFormatPartTypes) => dateParts.find(p => p.type === type)!.value;
    const date = [part("year"), part("month"), part("day")].join("-");
    const year = Number(part("year")), month = Number(part("month"));
    const start = month >= 4 ? year : year - 1;
    const fiscal = String(start).slice(-2) + String(start + 1).slice(-2);
    await c.execute("INSERT INTO gst_invoice_sequence (fiscal_year,last_number) VALUES (?,1) ON DUPLICATE KEY UPDATE last_number=last_number+1", [fiscal]);
    const [seq] = await c.query<RowDataPacket[]>("SELECT last_number FROM gst_invoice_sequence WHERE fiscal_year=?", [fiscal]);
    const inv: Invoice = { ...tax, number: `AQ${fiscal}-${String(seq[0].last_number).padStart(8,"0")}`,
      date, orderId:id, customer:o.customer_name, place:"Maharashtra (27)", seller, gstin, sellerAddress,
      address:[o.address_line1,o.address_line2,o.landmark,o.city,o.state,o.pincode].filter(Boolean).join(", ") };
    await c.execute("INSERT INTO gst_invoices (order_id,invoice_number,snapshot) VALUES (?,?,?)", [id, inv.number, JSON.stringify(inv)]);
    await c.commit();
    return render(inv);
  } catch (error) {
    await c.rollback();
    return new Response(error instanceof Error && !("sql" in error) ? error.message : "Could not save invoice.", { status: 409 });
  } finally { c.release(); }
}
