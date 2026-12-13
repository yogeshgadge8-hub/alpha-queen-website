"use client";

import { useState, type FormEvent } from "react";

type Product = { id: number; name: string; price: number };

export function DirectSale({ onSaved }: { onSaved: () => Promise<void> }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [productId, setProductId] = useState("");
  const [price, setPrice] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const product = products.find((p) => String(p.id) === productId);

  const load = async () => {
    try {
      const result = await fetch("/api/catalog", { cache: "no-store" });
      if (!result.ok) throw new Error("Could not load products. Close and reopen Direct Sale to retry.");
      setProducts((await result.json()).products);
    } catch (error) { setStatus((error as Error).message); }
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch("/api/orders", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...Object.fromEntries(fields), source: "direct", productId, price, quantity,
          handedOver: fields.has("handedOver"), transactionValueConfirmed: fields.has("transactionValueConfirmed") }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not save direct sale.");
      form.reset();
      setProductId(""); setPrice(""); setQuantity("1");
      setStatus(`Direct sale saved: ${data.order.id}.`);
      await onSaved();
    } catch (error) { setStatus((error as Error).message); }
    finally { setBusy(false); }
  };
  return <details className="no-print" onToggle={(e) => { if (e.currentTarget.open) void load(); }}>
    <summary>Direct Sale / Hand Delivery</summary>
    <form className="social-order-form" onSubmit={save}>
      <div className="orders-title"><small>IN-PERSON SALE · MAHARASHTRA</small><h2>Direct Sale</h2><p>Record a completed cash or direct UPI sale. No courier or payment link.</p></div>
      <div className="order-form-grid">
        <label className="wide"><span>Product / pack</span><select required value={productId} onChange={(e) => {
          const id = e.target.value;
          setProductId(id); setPrice(String(products.find((p) => String(p.id) === id)?.price ?? ""));
        }}><option value="">Select product</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} · ₹{p.price}</option>)}</select></label>
        <label><span>Quantity (packs / units)</span><input required type="number" min={1} max={25} value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>
        <label><span>Final unit price ₹ (GST included)</span><input required type="number" min={1} max={1000000} value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        {product && price && <p className="wide">Regular ₹{product.price} per unit · Discount ₹{Math.max(0, product.price - Number(price))} per unit · Received <b>₹{Number(price) * Number(quantity)}</b></p>}
        <label><span>Customer name</span><input name="customerName" maxLength={160} required /></label>
        <label><span>Mobile (optional)</span><input name="mobile" inputMode="numeric" pattern="[0-9]{10}" maxLength={10} /></label>
        <label className="wide"><span>Billing address</span><input name="addressLine1" maxLength={255} required /></label>
        <label><span>City (Maharashtra)</span><input name="city" maxLength={120} required /></label>
        <label><span>PIN code</span><input name="pincode" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required /></label>
        <label><span>Payment received via</span><select name="method"><option>Cash</option><option>UPI</option></select></label>
      </div>
      <p><label><input type="checkbox" name="handedOver" required /> Payment received and goods handed over in Maharashtra.</label></p>
      <p><label><input type="checkbox" name="transactionValueConfirmed" /> Confirm this paid price is also the GST invoice value. If unsure (e.g. a related-person sale), leave unchecked to record payment without issuing a GST invoice.</label></p>
      <button className="primary" disabled={busy || !products.length}>{busy ? "Saving…" : "Save direct sale"}</button>
      {status && <p role="status">{status}</p>}
    </form>
  </details>;
}
