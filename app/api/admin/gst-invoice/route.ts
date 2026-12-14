import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { currentAdmin } from "@/db/admin-auth";
import { database, ensureSchema } from "@/db/mysql";
import { calculateGstInvoice, quotationGst, enabledSaleTax, canIssueGstInvoice, comboMembers } from "@/lib/gst-invoice-calculation";
import { allocateComboPreview } from "@/lib/combo-invoice-preview";
import { reportRange, salesDay } from "@/lib/sales-report";

type Invoice = ReturnType<typeof calculateGstInvoice> & {
  number: string; date: string; orderId: string; customer: string; address: string;
  place: string; seller: string; gstin: string; sellerAddress: string;
  comboDetails?: (ComboDetail | null | undefined)[];
  paymentReference?: string;
};
const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (ch) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
const amount = (paise: number) => (paise / 100).toFixed(2);
// Fit each invoice independently, including when printing a batch or using Cmd+P.
const invoicePrintFit = `<script>
  function fitInvoices() {
    document.documentElement.classList.add('invoice-measure');
    try {
      for (const invoice of document.querySelectorAll('.gst-invoice')) {
        const available = (6 * 25.4 - 5 - 6 - 2) * 96 / 25.4;
        // Reflow at a wider logical width before scaling so the printed
        // border stays full width instead of shrinking towards the middle.
        const fit = scale => {
          invoice.style.setProperty('--invoice-layout-width', (93.6 / scale) + 'mm');
          return invoice.getBoundingClientRect().height * scale <= available;
        };
        let scale = 1;
        if (!fit(1)) {
          let low = .5, high = 1;
          while (!fit(low)) low /= 2;
          for (let i = 0; i < 12; i++) {
            const mid = (low + high) / 2;
            if (fit(mid)) low = mid; else high = mid;
          }
          scale = low;
        }
        fit(scale);
        invoice.style.setProperty('--invoice-print-scale', String(scale));
      }
    } finally {
      document.documentElement.classList.remove('invoice-measure');
    }
  }
  window.addEventListener('beforeprint', fitInvoices);
  fitInvoices();
</script>`;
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
type ComboDetail = { name: string; mrpUnit?: number; regularUnit: number; discountUnit: number };
type PreviewItem = Parameters<typeof calculateGstInvoice>[0]["items"][number] & { regularPrice?: number };
async function itemizeCombos(db: Pick<PoolConnection, "query">, original: PreviewItem[]) {
  const required = [...new Set(original.flatMap(item => comboMembers[item.id] ?? []))];
  const catalog = new Map<number, { name: string; unit: number; mrpUnit?: number }>();
  if (required.length) {
    const [components] = await db.query<RowDataPacket[]>(
      `SELECT id, name, price, old_price FROM store_products WHERE id IN (${required.map(() => "?").join(",")})`, required);
    for (const row of components) catalog.set(Number(row.id), { name: String(row.name),
      unit: Math.round(Number(row.price) * 100),
      mrpUnit: Number(row.old_price) > 0 ? Math.round(Number(row.old_price) * 100) : undefined });
  }
  const details: (ComboDetail | undefined)[] = [];
  const items = original.flatMap<PreviewItem>((item, previewComboGroup) => {
    const ids = comboMembers[item.id];
    if (!ids) {
      const regularUnit = Math.round((item.regularPrice ?? 0) * 100);
      const discountUnit = regularUnit - Math.round(item.price * 100);
      details.push(discountUnit > 0 ? { name: "Direct sale", regularUnit, discountUnit } : undefined);
      return [{ ...item, previewComboGroup: undefined }];
    }
    const prices = ids.map(sku => catalog.get(sku)?.unit ?? 0);
    const unit = Math.round(item.price * 100);
    if (unit > prices.reduce((a, b) => a + b, 0)) throw new Error("Current standalone prices are below the combo sale price.");
    const split = allocateComboPreview(unit, prices);
    return ids.map((sku, i) => {
      details.push({ name: item.name.split("|")[0].trim(), mrpUnit: catalog.get(sku)?.mrpUnit,
        regularUnit: prices[i], discountUnit: prices[i] - split[i] });
      return { id: String(sku), name: catalog.get(sku)!.name, qty: item.qty, price: split[i] / 100, previewComboGroup };
    });
  });
  return { items, details };
}
function render(inv: Invoice, preview = false, details = inv.comboDetails ?? []) {
  const e = escape, t = inv.totals;
  const rows = inv.lines.map((l, i) => {
    const d = details[i];
    const priceLine = d ? `<tr class="price-detail"><td colspan="5"><small>Per unit: ${d.mrpUnit ? `MRP ₹${amount(d.mrpUnit)} · ` : ""}Selling ₹${amount(d.regularUnit)} · Discount ₹${amount(d.discountUnit)} · Final ₹${amount(d.regularUnit - d.discountUnit)}</small></td></tr>` : "";
    const label = d && (i === 0 || details[i - 1]?.name !== d.name) && d.name !== "Direct sale" ? `<small>${e(d.name)}</small>` : "";
    return `<tr><td><b>${e(shortNames[l.id] ?? l.name)}</b><small>HSN ${e(l.hsn)}</small>${label}</td><td>${l.qty}</td><td>${amount(l.taxable)}</td><td>${d ? `${l.rate}%` : `${amount(l.cgst + l.sgst + l.igst)}<small>${l.rate}%</small>`}</td><td>${amount(l.gross)}</td></tr>${priceLine}`;
  }).join("");
  const discount = details.reduce((sum, detail, i) => sum + (detail?.discountUnit ?? 0) * inv.lines[i].qty, 0);
  const totals = [["Taxable", t.taxable], ["CGST", t.cgst], ["SGST", t.sgst], ["IGST", t.igst],
    ["Total GST", t.cgst + t.sgst + t.igst], ["Paid total", t.gross]]
    .map(([label, value], i) => `<div class="${i === 5 ? "paid" : i === 4 ? "total-gst" : ""}"><dt>${label}</dt><dd>₹${amount(Number(value))}</dd></div>`).join("");
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><title>${e(inv.number)}</title>
  <style>
    @page{size:4in 6in;margin:5mm 4mm 6mm}
    body{font:10pt/1.15 Arial,sans-serif;margin:0;color:#111;font-variant-numeric:tabular-nums}
    @media screen{
      body{background:#e9e9e9;text-align:center;overflow-x:auto}
      .invoice-sheet{position:relative;width:4in;height:6in;margin:12px auto 8px;background:#fff;text-align:left;box-shadow:0 1px 7px #0004}
      .gst-invoice{position:absolute;top:5mm;left:50%;width:var(--invoice-layout-width,93.6mm);transform:translateX(-50%) scale(var(--invoice-print-scale,1));transform-origin:top center}
    }
    .gst-invoice{border:1px solid #222;padding:2.5mm;box-decoration-break:clone;-webkit-box-decoration-break:clone}
    header{padding-bottom:2mm;border-bottom:1px solid #222}h1,h2{margin:0}h1{font-size:15pt}h2{font-size:10pt}
    p{margin:1.5mm 0;overflow-wrap:anywhere}
    table{width:100%;border-collapse:collapse;table-layout:fixed}
    td,th{padding:.9mm .7mm;border-bottom:1px solid #aaa;text-align:right;vertical-align:top}
    td:first-child,th:first-child{text-align:left;overflow-wrap:anywhere}
    td:not(:first-child),th:not(:first-child){white-space:nowrap}
    tr,.totals{break-inside:avoid}td small{display:block;margin-top:.5mm}
    tr:has(+ .price-detail) td{border-bottom:0;padding-bottom:.4mm}
    .price-detail td{padding-top:0;padding-bottom:1mm;white-space:normal;text-align:left}
    .price-detail small{margin:0}
    .totals{width:52mm;max-width:100%;margin:1.5mm 0 0 auto}
    .totals div{display:grid;grid-template-columns:1fr auto;gap:2mm;padding:.25mm .7mm}
    dd{margin:0;text-align:right;white-space:nowrap}.total-gst,.paid{font-weight:bold}
    .totals .paid{border-top:1px solid #222;margin-top:.7mm;padding-top:1mm}
    .invoice-thanks{border-top:1px solid #aaa;margin:2mm 0 0;padding-top:1.5mm;text-align:center;font-weight:bold;break-inside:avoid}
    .invoice-feedback{display:block;margin-top:.8mm;font-weight:normal}
    .invoice-feedback a{color:inherit;text-decoration:none}
    .invoice-measure .gst-invoice{transform:none!important}
    .invoice-measure .gst-invoice,.gst-invoice{box-sizing:border-box}
    .invoice-measure .gst-invoice{width:var(--invoice-layout-width,93.6mm)}
    @media print{
      button{display:none}
      .invoice-sheet{position:relative;height:calc(6in - 13mm);break-inside:avoid;overflow:hidden}
      .gst-invoice{position:absolute;top:0;left:50%;width:var(--invoice-layout-width,93.6mm);transform:translateX(-50%) scale(var(--invoice-print-scale,1));transform-origin:top center}
    }
  </style>
  <div class="invoice-sheet"><main class="gst-invoice"><header><h1>${e(inv.seller)}</h1><h2>${preview ? "GST breakdown preview" : "Tax Invoice"}</h2></header>
  ${preview ? "<p><b>Preview only — not a GST tax invoice.</b> Uses configured sales codes where available and supplier reference codes otherwise. No invoice number was issued.</p>" : ""}
  <p><b>Sold by: ${e(inv.seller)}</b><br>${e(inv.sellerAddress)}<br>GSTIN: ${e(inv.gstin)}</p>
  <p><b>Invoice:</b> ${e(inv.number)} · ${e(inv.date)}<br>Order: ${e(inv.orderId)}${inv.paymentReference ? `<br>Paid via Razorpay · Ref: ${e(inv.paymentReference)}` : ""}</p>
  <p><b>Bill to / Ship to</b><br>${e(inv.customer)}<br>${e(inv.address)}<br>Place of supply: ${e(inv.place)}</p>
  <table><colgroup><col style="width:41%"><col style="width:9%"><col style="width:17%"><col style="width:16%"><col style="width:17%"></colgroup><thead><tr><th>Product</th><th>Qty</th><th>Taxable</th><th>GST</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
  ${preview && details.some(Boolean) ? "<p>Combo split uses current standalone prices for reference only; it does not determine supply classification.</p>" : ""}
  <dl class="totals">${discount > 0 ? `<div><dt>Before discount</dt><dd>₹${amount(t.gross + discount)}</dd></div><div><dt>Discount</dt><dd>−₹${amount(discount)}</dd></div>` : ""}${totals}</dl>
  ${preview ? "" : '<p>Reverse charge: No</p>'}<footer class="invoice-thanks">Thank you for shopping with Alpha Queen!<span class="invoice-feedback">Please share your valuable feedback on <a href="https://alphaqueenofficial.com/">alphaqueenofficial.com</a> or on <a href="https://www.amazon.in/">Amazon.in</a> if you purchased there.</span></footer></main></div><button onclick="window.print()">${preview ? "Print preview" : "Print invoice"}</button>${invoicePrintFit}</html>`,
  { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store", "Content-Type": "text/html; charset=utf-8" };
  if (!(await currentAdmin())) return new Response("Admin access required.", { status: 403, headers });
  const params = new URL(request.url).searchParams;
  const day = params.get("date");
  const month = params.get("month") ?? "";
  if (day !== null) {
    try { reportRange(new URLSearchParams({period:"custom",from:day,to:day})); }
    catch { return new Response("Choose a valid order date.", {status:400,headers}); }
  } else if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) || month > salesDay().slice(0,7)) {
    return new Response("Choose a valid invoice month.", { status: 400, headers });
  }
  try {
    await ensureSchema();
    const db = database();
    await db.query(`CREATE TABLE IF NOT EXISTS gst_invoices (
      order_id VARCHAR(40) PRIMARY KEY, invoice_number VARCHAR(16) NOT NULL UNIQUE, snapshot LONGTEXT NOT NULL
    ) ENGINE=InnoDB`);
    const [rows] = day !== null ? await db.query<RowDataPacket[]>(`SELECT i.invoice_number,i.order_id,i.snapshot,o.status,o.created_at
      FROM gst_invoices i INNER JOIN orders o ON o.id=i.order_id
      WHERE o.created_at >= DATE_SUB(?, INTERVAL 1 DAY) AND o.created_at < DATE_ADD(?, INTERVAL 2 DAY)
      ORDER BY i.invoice_number`,[day,day]) : await db.query<RowDataPacket[]>(`SELECT i.invoice_number,i.order_id,i.snapshot,o.status
      FROM gst_invoices i LEFT JOIN orders o ON o.id=i.order_id
      WHERE LEFT(JSON_UNQUOTE(JSON_EXTRACT(i.snapshot,'$.date')),7)=? ORDER BY i.invoice_number`,[month]);
    const sheets: string[] = [];
    let styles = "";
    for (const row of rows) {
      if (day !== null && salesDay(new Date(row.created_at)) !== day) continue;
      const snapshot = JSON.parse(row.snapshot) as Invoice;
      if (snapshot.number !== row.invoice_number || snapshot.orderId !== row.order_id || (day === null && !snapshot.date.startsWith(month+"-"))) {
        throw new Error("Invoice snapshot mismatch");
      }
      const html = await render(snapshot).text();
      const main = html.match(/<main class="gst-invoice">[\s\S]*?<\/main>/)?.[0];
      if (!main) throw new Error("Could not render archived invoice");
      styles ||= html.match(/<style>[\s\S]*?<\/style>/)?.[0] ?? "";
      const copy = row.status === "cancelled"
        ? main.replace("<h2>Tax Invoice</h2>", "<h2>CANCELLED - Archive copy</h2>")
        : main;
      sheets.push(`<div class="invoice-sheet">${copy}</div>`);
    }
    const period = day ?? month;
    return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Alpha Queen GST Invoices ${period}</title>${styles}
      <style>.batch-controls{margin:16px auto;text-align:center}@media print{.batch-controls{display:none}.invoice-sheet + .invoice-sheet{break-before:page}}</style>
      <div class="batch-controls"><h1>GST invoice copies · ${period}</h1>
      ${day === null ? "" : "<p>Grouped by the date the orders were received (IST). Only already-issued GST invoices are included.</p>"}
      <p>${sheets.length ? `${sheets.length} issued records · Cancelled copies marked · No new invoices issued` : "No issued invoices for this selection."}</p>
      ${sheets.length ? '<button onclick="window.print()">Print / Save as PDF</button>' : ""}</div>
      ${sheets.join("")}${invoicePrintFit}</html>`, { headers });
  } catch {
    return new Response("Could not prepare the invoice bundle. No invoices were issued or changed.", { status:500,headers });
  }
}

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") !== "same-origin" || !(await currentAdmin())) {
    return new Response("Admin access required.", { status: 403 });
  }
  const data = await request.formData();
  if (data.get("mode") === "batch") return issueBatch(data.getAll("orderIds").map(String));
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
      const { items, details } = await itemizeCombos(database(), JSON.parse(o.items_json));
      const tax = calculateGstInvoice({ items, total: Number(o.total),
        shipping: Number(o.shipping), interstate: !local }, { ...quotationGst, ...enabledSaleTax });
      return render({ ...tax, number: "PREVIEW", orderId: id, date: "Not issued", customer: o.customer_name,
        place: o.state, seller: "ALPHA QUEEN", gstin: "27DXPPG1221Q1Z2",
        sellerAddress: "402, B Wing, 4th Floor, Parvati Residency, Manjarwadi Road, Narayangaon, Warulwadi, Pune, Maharashtra 410504",
        address: [o.address_line1,o.address_line2,o.landmark,o.city,o.state,o.pincode].filter(Boolean).join(", ") }, true, details);
    } catch {
      return new Response("Preview unavailable for this order. Check that each item has a quotation HSN and that order totals match.", {status: 409});
    }
  }
  if (data.get("mode") !== "issue") return new Response("Choose Issue / Reprint Tax Invoice.", { status: 400 });
  return issueInvoice(id);
}

async function issueBatch(requested: string[]) {
  const ids = [...new Set(requested)];
  if (!ids.length || ids.length > 50 || ids.some(id => !/^AQ-[A-Z0-9-]{6,37}$/i.test(id))) {
    return new Response("Select 1–50 valid orders.", { status: 400 });
  }
  const documents: string[] = [];
  const errors: string[] = [];
  let styles = "";
  for (const id of ids) {
    try {
      const invoice = await issueInvoice(id);
      const html = await invoice.text();
      const document = html.match(/<main class="gst-invoice">[\s\S]*?<\/main>/)?.[0];
      if (!invoice.ok || !document) {
        errors.push(`<li>${escape(id)}: ${escape(invoice.ok ? "Print layout unavailable. Reprint this invoice individually." : html)}</li>`);
        continue;
      }
      styles ||= html.match(/<style>[\s\S]*?<\/style>/)?.[0] ?? "";
      documents.push(`<div class="invoice-sheet">${document}</div>`);
    } catch {
      errors.push(`<li>${escape(id)}: Could not prepare this invoice. Retry individually.</li>`);
    }
  }
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><title>GST invoice batch</title>${styles}
    <style>.batch-controls{margin:0 0 4mm}@media print{.batch-controls{display:none}.invoice-sheet + .invoice-sheet{break-before:page}}</style>
    <div class="batch-controls"><h1>GST invoice batch</h1><p>${documents.length} ready · ${errors.length} skipped</p>
    ${errors.length ? `<ul>${errors.join("")}</ul>` : ""}${documents.length ? '<button onclick="window.print()">Print all invoices (4 × 6 in)</button>' : ""}</div>
    ${documents.join("")}${invoicePrintFit}</html>`, { status: documents.length ? 200 : 409,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

async function issueInvoice(id: string) {
  const seller = process.env.GST_INVOICE_SELLER?.trim() || "ALPHA QUEEN";
  const sellerAddress = process.env.GST_INVOICE_ADDRESS?.trim() ||
    "402, B Wing, 4th Floor, Parvati Residency, Manjarwadi Road, Milkat No. 6239, Narayangaon, Warulwadi, Pune, Maharashtra 410504";
  const gstin = process.env.GST_INVOICE_GSTIN?.trim() || "27DXPPG1221Q1Z2";
  if (process.env.GST_INVOICE_ISSUE_ENABLED === "false" || !/^27[A-Z0-9]{13}$/.test(gstin)) {
    return new Response("GST invoice issuance is disabled.", { status: 409 });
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
    if (existing[0]) {
      await c.commit();
      if (o?.source === "direct" && o.status === "cancelled") {
        return new Response("This invoice is marked cancelled in Order Desk. The original record is retained and cannot be reprinted as an active invoice.", { status: 409 });
      }
      return render(JSON.parse(existing[0].snapshot));
    }
    const items = o ? JSON.parse(o.items_json) : [];
    if (!o || !Array.isArray(items) || !canIssueGstInvoice({
      source: o.source, paymentStatus: o.payment_status, status: o.status,
      state: String(o.state), shipping: Number(o.shipping), items, note: o.note,
    })) throw new Error("Issuance requires an eligible paid Maharashtra order with verified invoice valuation, no shipping charge and invoice-enabled products.");
    const itemized = await itemizeCombos(c, items);
    const tax = calculateGstInvoice({ items: itemized.items, total: Number(o.total),
      shipping: Number(o.shipping), interstate: false }, enabledSaleTax);
    const dateParts = new Intl.DateTimeFormat("en-IN", {timeZone:"Asia/Kolkata", year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
    const part = (type: Intl.DateTimeFormatPartTypes) => dateParts.find(p => p.type === type)!.value;
    const date = [part("year"), part("month"), part("day")].join("-");
    const year = Number(part("year")), month = Number(part("month"));
    const start = month >= 4 ? year : year - 1;
    const fiscal = String(start).slice(-2) + String(start + 1).slice(-2);
    await c.execute("INSERT INTO gst_invoice_sequence (fiscal_year,last_number) VALUES (?,1) ON DUPLICATE KEY UPDATE last_number=last_number+1", [fiscal]);
    const [seq] = await c.query<RowDataPacket[]>("SELECT last_number FROM gst_invoice_sequence WHERE fiscal_year=?", [fiscal]);
    const [directPayments] = o.source === "direct" ? await c.query<RowDataPacket[]>(
      "SELECT payment_id FROM razorpay_orders WHERE order_id = ?", [id]) : [[]];
    const inv: Invoice = { ...tax, number: `AQ${fiscal}-${String(seq[0].last_number).padStart(8,"0")}`,
      paymentReference: directPayments[0]?.payment_id ?? undefined,
      date, orderId:id, customer:o.customer_name, place:"Maharashtra (27)", seller, gstin, sellerAddress, comboDetails: itemized.details,
      address:[o.address_line1,o.address_line2,o.landmark,o.city,o.state,o.pincode].filter(Boolean).join(", ") };
    await c.execute("INSERT INTO gst_invoices (order_id,invoice_number,snapshot) VALUES (?,?,?)", [id, inv.number, JSON.stringify(inv)]);
    await c.commit();
    return render(inv);
  } catch (error) {
    await c.rollback();
    return new Response(error instanceof Error && !("sql" in error) ? error.message : "Could not save invoice.", { status: 409 });
  } finally { c.release(); }
}
