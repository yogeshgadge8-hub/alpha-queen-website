"use client";

import { useEffect, useState, type FormEvent } from "react";
import QRCode from "qrcode";

type Product = { id: number; name: string; price: number };

export function DirectPaymentLink({ path }: { path: string }) {
  const [qr, setQr] = useState("");
  const [show, setShow] = useState(false);
  const url = typeof window === "undefined" ? path : new URL(path, window.location.origin).href;
  useEffect(() => {
    if (!show) return;
    let active = true;
    void QRCode.toDataURL(url, { width: 256, margin: 2 }).then(value => { if (active) setQr(value); }).catch(() => {});
    return () => { active = false; };
  }, [show, url]);
  return <div className="no-print">
    <button type="button" onClick={() => setShow(value => !value)}>{show ? "Hide payment QR" : "Show payment link & QR"}</button>
    {show && <div>
      <p>Valid for 24 hours from order creation. QR opens the same checkout link.</p>
      {/* Generated locally; the private checkout URL is not sent to a QR service. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {qr && <img src={qr} width={256} height={256} alt="Scan to open this order’s Razorpay checkout" />}
      <p><a href={url} target="_blank" rel="noopener noreferrer">Open customer payment link</a></p>
      <label>Shareable payment link <input type="text" readOnly value={url} onFocus={e => e.currentTarget.select()} /></label>
    </div>}
  </div>;
}

export function DirectSale({ onSaved }: { onSaved: () => Promise<void> }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [productId, setProductId] = useState("");
  const [price, setPrice] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [method, setMethod] = useState("Cash");
  const [paymentPath, setPaymentPath] = useState("");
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
    setPaymentPath("");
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
      setPaymentPath(data.paymentPath ?? "");
      setStatus(data.paymentPath ? `Payment pending: ${data.order.id}.` : `Direct sale saved: ${data.order.id}.`);
      await onSaved();
    } catch (error) { setStatus((error as Error).message); }
    finally { setBusy(false); }
  };
  useEffect(() => { void load(); }, []);

  return <section className="no-print" aria-label="Direct Sale / Hand Delivery">
    <form className="social-order-form" onSubmit={save}>
      <div className="orders-title"><small>HAND DELIVERY · MAHARASHTRA</small><h2>Direct Sale</h2><p>Record a completed cash or direct UPI sale, or request payment with Razorpay. No courier.</p></div>
      <div className="order-form-grid">
        <label className="wide"><span>Product / pack</span><select required value={productId} onChange={(e) => {
          const id = e.target.value;
          setProductId(id); setPrice(String(products.find((p) => String(p.id) === id)?.price ?? ""));
        }}><option value="">Select product</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} · ₹{p.price}</option>)}</select></label>
        <label><span>Quantity (packs / units)</span><input required type="number" min={1} max={25} value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>
        <label><span>Final unit price ₹ (GST included)</span><input required type="number" min={1} max={1000000} value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        {product && price && <p className="wide">Regular ₹{product.price} per unit · Discount ₹{Math.max(0, product.price - Number(price))} per unit · Total <b>₹{Number(price) * Number(quantity)}</b></p>}
        <label><span>Customer name</span><input name="customerName" maxLength={160} required /></label>
        <label><span>Mobile (optional)</span><input name="mobile" inputMode="numeric" pattern="[0-9]{10}" maxLength={10} /></label>
        <label className="wide"><span>Billing address</span><input name="addressLine1" maxLength={255} required /></label>
        <label><span>City (Maharashtra)</span><input name="city" maxLength={120} required /></label>
        <label><span>PIN code</span><input name="pincode" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required /></label>
        <label><span>Payment method</span><select name="method" value={method} onChange={e => setMethod(e.target.value)}><option value="Cash">Cash</option><option value="UPI">Direct UPI / PhonePe QR</option><option value="Razorpay">Razorpay payment link & QR</option></select></label>
      </div>
      {method === "Razorpay" ? <p>Payment stays pending until Razorpay verifies the full amount. Mark handed over separately.</p>
        : <p><label><input type="checkbox" name="handedOver" required /> Payment received and goods handed over in Maharashtra.</label></p>}
      <p><label><input type="checkbox" name="transactionValueConfirmed" /> Confirm this paid price is also the GST invoice value. If unsure (e.g. a related-person sale), leave unchecked to record payment without issuing a GST invoice.</label></p>
      <button className="primary" disabled={busy || !products.length}>{busy ? "Saving…" : method === "Razorpay" ? "Create payment link" : "Save direct sale"}</button>
      {status && <p role="status">{status}</p>}
    </form>
    {paymentPath && <DirectPaymentLink path={paymentPath} />}
  </section>;
}
