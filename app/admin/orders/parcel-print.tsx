"use client";

import { useRef, useState } from "react";
import { canIssueGstInvoice } from "@/lib/gst-invoice-calculation";

type PrintOrder = {
  id: string; createdAt: string; customerName: string;
  addressLine1: string; addressLine2: string; landmark: string; city: string; state: string; pincode: string;
  source?: string; paymentStatus?: string; status?: string; note?: string;
  items: { id?: string; name: string; qty: number; price: number }[]; subtotal: number; shipping: number; total: number;
};
type Label = { awb?: string; file?: File };
type BatchRow = { order: PrintOrder; awb: string };
const money = (value: number) => `₹${value.toFixed(2)}`;
const styles = `
  @page { size: 4in 6in; margin: 5mm; }
  * { box-sizing: border-box; }
  body { margin:0; font:9.5pt/1.3 Arial,sans-serif; color:#000; background:white; }
  section { overflow-wrap:anywhere; }
  section + section { break-before:page; }
  h1 { margin:0; font-size:16pt; }
  h2 { margin:0; font-size:13pt; }
  p { margin:2mm 0; }
  .reference { border-block:1pt solid; padding:1.5mm 0; margin:2mm 0; }
  .receipt-header { display:flex; justify-content:space-between; align-items:baseline; gap:3mm; }
  .document-type { font-size:10pt; text-align:right; }
  .disclaimer { font-size:8pt; }
  .address { margin:0 0 2.5mm; }
  table { width:100%; border-collapse:collapse; table-layout:fixed; }
  th, td { padding:1.2mm 1mm; border-bottom:1px solid #aaa; text-align:left; vertical-align:top; }
  th:not(:first-child), td:not(:first-child) { text-align:right; white-space:nowrap; font-size:8pt; }
  thead { display:table-header-group; }
  tr, .reference, .totals { break-inside:avoid; }
  .totals { margin:4mm 0 0 auto; max-width:68mm; }
  .totals div { display:flex; justify-content:space-between; gap:2mm; }
`;

function printThermalReceipt(contents: HTMLDivElement, title: string) {
  const frame = document.createElement("iframe");
  frame.title = "4 × 6 inch thermal receipt print preview";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;";
  document.body.append(frame);
  const target = frame.contentWindow;
  const doc = frame.contentDocument;
  if (!target || !doc) { frame.remove(); throw new Error("Could not open the print preview."); }
  doc.title = title;
  const style = doc.createElement("style");
  style.textContent = styles;
  doc.head.append(style);
  doc.body.append(...Array.from(contents.children, (section) => doc.importNode(section, true)));
  target.addEventListener("afterprint", () => frame.remove(), { once: true });
  try { target.focus(); target.print(); }
  catch { frame.remove(); throw new Error("Could not print. Try again from desktop Chrome."); }
}

function Receipt({ order, awb, sequence }: { order: PrintOrder; awb?: string; sequence?: string }) {
  return <section>
    <header className="receipt-header"><h1>ALPHA QUEEN</h1><strong className="document-type">Paid order receipt</strong></header>
    <p className="disclaimer">Not a GST tax invoice</p>
    <p className="address"><strong>Sold by: ALPHA QUEEN</strong><br />
      402, B Wing, 4th Floor, Parvati Residency<br />
      Manjarwadi Road, Milkat No. 6239<br />
      Narayangaon, Warulwadi, Pune, Maharashtra — 410504<br />
      <strong>GSTIN:</strong> 27DXPPG1221Q1Z2
    </p>
    <div className="reference">
      <h2>{order.id}</h2>
      {awb && <p><strong>AWB: {awb}</strong>{sequence && ` · ${sequence}`}</p>}
      <p>{new Date(order.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</p>
    </div>
    <p className="address"><strong>Ship to</strong><br />{order.customerName}<br />{order.addressLine1}, {order.addressLine2}{order.landmark ? `, ${order.landmark}` : ""}<br />{order.city}, {order.state} — {order.pincode}</p>
    <table><colgroup><col /><col style={{ width: "9mm" }} /><col style={{ width: "16mm" }} /><col style={{ width: "18mm" }} /></colgroup><thead><tr><th>Product</th><th>Qty</th><th>Unit</th><th>Amount</th></tr></thead><tbody>{order.items.map((item, index) => <tr key={index}><td>{item.name}</td><td>{item.qty}</td><td>{money(item.price)}</td><td>{money(item.price * item.qty)}</td></tr>)}</tbody></table>
    <div className="totals"><div><span>Subtotal</span><span>{money(order.subtotal)}</span></div><div><span>Shipping</span><span>{money(order.shipping)}</span></div><div><strong>Paid total</strong><strong>{money(order.total)}</strong></div></div>
  </section>;
}

export function PrintOrderReceipt({ order }: { order: PrintOrder }) {
  const contents = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  return <>
    <button type="button" onClick={() => {
      if (!contents.current) return;
      setError("");
      try { printThermalReceipt(contents.current, `${order.id}-receipt-4x6`); }
      catch (caught) { setError(caught instanceof Error ? caught.message : "Could not print."); }
    }}>Print receipt (4 × 6 in)</button>
    <form action="/api/admin/gst-invoice" method="post" target="_blank" style={{ display: "inline" }}>
      <input type="hidden" name="orderId" value={order.id} />
      <button type="submit" name="mode" value="preview">Preview GST breakdown (4 × 6 in)</button>
      {canIssueGstInvoice(order) && <button type="submit" name="mode" value="issue">Issue / Reprint Tax Invoice (4 × 6 in)</button>}
    </form>
    {error && <span role="alert">{error}</span>}
    <div ref={contents} hidden><Receipt order={order} /></div>
  </>;
}

export function GstInvoiceBatch({ orders }: { orders: PrintOrder[] }) {
  const eligible = orders.filter(order => canIssueGstInvoice(order) &&
    (order.status === "confirmed" || order.status === "packed"));
  const [selected, setSelected] = useState<string[]>([]);
  const chosen = eligible.filter(order => selected.includes(order.id));
  return <details className="order-print-help no-print">
    <summary><strong>Print GST Invoice Batch (4 × 6 in)</strong></summary>
    <p>Paid, confirmed or packed website or Shopify orders eligible for GST invoicing. No courier label is needed. First print issues the invoice; reprint keeps the same number.</p>
    <form action="/api/admin/gst-invoice" method="post" target="_blank">
      <input type="hidden" name="mode" value="batch" />
      {eligible.length === 0 && <p>No eligible confirmed orders awaiting shipping.</p>}
      {eligible.length > 0 && <>
        <button type="button" onClick={() => setSelected(eligible.slice(0, 50).map(order => order.id))}>
          {eligible.length > 50 ? "Select first 50" : "Select all"}
        </button>{" "}
        <button type="button" onClick={() => setSelected([])}>Clear selection</button>
        {eligible.map(order => <div key={order.id}><label>
          <input type="checkbox" name="orderIds" value={order.id} checked={selected.includes(order.id)}
            onChange={event => {
              const checked = event.target.checked;
              setSelected(current => checked ? [...current, order.id] : current.filter(id => id !== order.id));
            }} /> {order.id} — {order.customerName}
        </label></div>)}
        <button className="primary" type="submit" disabled={!chosen.length || chosen.length > 50}>
          Issue / Reprint selected invoices ({chosen.length})
        </button>
        {chosen.length > 50 && <p>Choose at most 50 orders per batch.</p>}
      </>}
    </form>
  </details>;
}

export function ParcelPrint({ orders }: { orders: PrintOrder[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [labels, setLabels] = useState<Record<string, Label>>({});
  const [batch, setBatch] = useState<{ rows: BatchRow[]; pdf: Blob; name: string }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const contents = useRef<HTMLDivElement>(null);
  const chosen = orders.filter(({ id }) => selected.includes(id));

  function updateLabel(id: string, values: Label) {
    setLabels((current) => ({ ...current, [id]: { ...current[id], ...values } }));
  }

  async function prepare() {
    setError("");
    setBusy(true);
    try {
      const { PDFDocument } = await import("pdf-lib");
      const output = await PDFDocument.create();
      const used = new Set<string>();
      const files = new Set<string>();
      const rows: BatchRow[] = [];
      for (const order of chosen) {
        const awb = labels[order.id]?.awb?.trim();
        const file = labels[order.id]?.file;
        if (!awb || !/^[a-z0-9-]{4,40}$/i.test(awb) || !file) throw new Error(`${order.id}: enter a valid AWB and attach its courier label PDF.`);
        if (used.has(awb.toUpperCase())) throw new Error(`AWB ${awb} was entered twice. Check the labels.`);
        if (file.size > 5 * 1024 * 1024) throw new Error(`${order.id}: label is over 5 MB.`);
        const bytes = await file.arrayBuffer();
        const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).join(",");
        if (files.has(digest)) throw new Error(`${order.id}: the same label PDF was already attached to another order.`);
        let source;
        try { source = await PDFDocument.load(bytes); }
        catch { throw new Error(`${order.id}: could not read the label PDF.`); }
        if (source.getPageCount() !== 1) throw new Error(`${order.id}: attach one label page, not a batch PDF.`);
        const { width, height } = source.getPage(0).getSize();
        if (Math.abs(width - 288) > 8 || Math.abs(height - 432) > 8 ||
          source.getPage(0).getRotation().angle % 360 !== 0) throw new Error(`${order.id}: download the courier's 4×6 portrait label, not an A4 label.`);
        const [page] = await output.copyPages(source, [0]);
        output.addPage(page);
        rows.push({ order, awb });
        used.add(awb.toUpperCase());
        files.add(digest);
      }
      const pdf = new Blob([new Uint8Array(await output.save())], { type: "application/pdf" });
      setBatch({ rows, pdf, name: `AQ-dispatch-${new Date().toISOString().replace(/[:.]/g, "-")}` });
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not prepare batch."); }
    finally { setBusy(false); }
  }

  function download() {
    if (!batch) return;
    const url = URL.createObjectURL(batch.pdf);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${batch.name}-AWB-4x6.pdf`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  function print() {
    if (!batch || !contents.current) return;
    setError("");
    try { printThermalReceipt(contents.current, `${batch.name}-receipts-4x6`); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Could not print."); }
  }

  return <details className="order-print-help no-print">
    <summary><strong>Print Dispatch Batch</strong></summary>
    <p>Use the courier-issued 4×6 PDF for each order. Match the AWB printed on that PDF before adding it. Label files stay on this device.</p>
    {!batch && <fieldset disabled={busy}>
      <legend>Paid orders awaiting dispatch in this view</legend>
      {!orders.length && <p>No eligible orders here. Switch to Awaiting dispatch.</p>}
      {orders.map((order) => <div key={order.id}>
        <label><input type="checkbox" checked={selected.includes(order.id)} onChange={(event) => {
          const checked = event.target.checked;
          setSelected((list) => checked ? [...list, order.id] : list.filter((id) => id !== order.id));
        }} /> {order.id} — {order.customerName}</label>
        {selected.includes(order.id) && <div className="order-form-grid">
          <label>Courier AWB <input value={labels[order.id]?.awb ?? ""} onChange={(event) => updateLabel(order.id, { awb: event.target.value })} /></label>
          <label>4×6 label PDF <input type="file" accept=".pdf,application/pdf" onChange={(event) => updateLabel(order.id, { file: event.target.files?.[0] })} />
          {labels[order.id]?.file?.name}</label>
        </div>}
      </div>)}
      <button type="button" className="primary" disabled={!chosen.length || chosen.length > 50} onClick={() => void prepare()}>Prepare batch ({chosen.length})</button>
      {chosen.length > 50 && <p>Choose at most 50 orders per batch.</p>}
    </fieldset>}
    {batch && <>
      <p><strong>Same print order for both printers.</strong> Match each label to the AWB on the receipt, not the customer name.</p>
      <ol>{batch.rows.map(({ order, awb }) => <li key={order.id}>{order.id} · AWB {awb}</li>)}</ol>
      <button type="button" className="primary" onClick={download}>Download AWB labels (4×6)</button>{" "}
      <button type="button" className="primary" onClick={print}>Print / save receipts (4 × 6 in)</button>{" "}
      <button type="button" onClick={() => { setBatch(undefined); setError(""); }}>Edit batch</button>
    </>}
    {error && <p role="alert">{error}</p>}
    <div ref={contents} hidden>
      {batch?.rows.map(({ order, awb }, i) => <Receipt key={order.id} order={order} awb={awb} sequence={`Parcel ${i + 1} of ${batch.rows.length}`} />)}
    </div>
  </details>;
}
