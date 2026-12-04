"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Script from "next/script";
import { isStorefrontCategory, products, type Product } from "@/lib/catalog";

type Address = { customerName: string; addressLine1: string; addressLine2: string; landmark: string; pincode: string; city: string; state: string };
const blankAddress: Address = { customerName: "", addressLine1: "", addressLine2: "", landmark: "", pincode: "", city: "", state: "Maharashtra" };

type CheckoutDetails = { key: string; id: string; amount: number; currency: string };
type PaymentResult = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayWindow = Window & { Razorpay?: new (options: {
  key: string; order_id: string; amount: number; currency: string; name: string;
  prefill: { name: string; contact: string }; handler: (payment: PaymentResult) => void;
  modal: { ondismiss: () => void };
}) => { open(): void } };

export default function CheckoutPage() {
  const [ids, setIds] = useState<number[]>([]);
  const [mobile, setMobile] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [whatsappCart, setWhatsappCart] = useState<string | undefined>();
  const [mobileReady, setMobileReady] = useState(false);
  const [address, setAddress] = useState<Address>(blankAddress);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [orderId, setOrderId] = useState("");
  const [paymentState, setPaymentState] = useState<"confirmed" | "pending" | "stock-review">("confirmed");
  const [gateway, setGateway] = useState({ enabled: false, testMode: false });
  const [gatewayLoaded, setGatewayLoaded] = useState(false);
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [stock, setStock] = useState<Record<number, number>>({});
  const [storeProducts, setStoreProducts] = useState<Product[]>(() => products.filter((product) => isStorefrontCategory(product.category)));

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("items") ?? "";
    const token = params.get("wa");
    setWhatsappCart(token ?? undefined);
    void fetch("/api/payments/razorpay", { cache: "no-store" })
      .then(async (response) => { if (response.ok) setGateway(await response.json()); })
      .catch(() => {});
    if (token !== null) {
      void fetch(`/api/whatsapp/cart?wa=${encodeURIComponent(token)}`, { cache: "no-store" })
        .then(async (response) => {
          const data = await response.json() as { ids?: number[]; error?: string };
          if (!response.ok || !data.ids) throw new Error(data.error ?? "Could not open checkout.");
          setIds(data.ids);
        })
        .catch((error: Error) => setError(error.message));
    } else {
      setIds(raw.split(",").map(Number).filter((id) => Number.isInteger(id) && id > 0));
    }
    const loadStock = async () => { const response = await fetch("/api/catalog", { cache: "no-store" }); const data = await response.json() as { products?: Product[]; catalog?: { productId: number; stock: number }[] }; if (response.ok) { setStoreProducts(data.products ?? []); setStock(Object.fromEntries((data.catalog ?? []).map((item) => [item.productId, item.stock]))); } };
    void loadStock(); const timer = window.setInterval(() => void loadStock(), 30_000); return () => window.clearInterval(timer);
  }, []);

  const items = useMemo(() => ids.map((id) => storeProducts.find((product) => product.id === id)).filter((product): product is Product => Boolean(product)), [ids, storeProducts]);
  const subtotal = items.reduce((sum, item) => sum + item.price, 0);
  const shipping = 0;
  const total = subtotal + shipping;
  const cartCounts = ids.reduce<Record<number, number>>((counts, id) => ({ ...counts, [id]: (counts[id] ?? 0) + 1 }), {});
  const insufficientStock = Object.entries(cartCounts).some(([id, quantity]) => (stock[Number(id)] ?? 0) < quantity);

  const continueWithMobile = () => {
    const clean = mobile.replace(/\D/g, "").slice(-10);
    if (clean.length !== 10) { setError("Enter a valid 10-digit mobile number"); return; }
    setMobile(clean); setError(""); setMobileReady(true);
  };

  const update = (key: keyof Address, value: string) => setAddress((current) => ({ ...current, [key]: value }));

  const placeOrder = async (event: FormEvent) => {
    event.preventDefault(); setSubmitting(true); setError("");
    try {
      if (insufficientStock) throw new Error("One or more products are out of stock or do not have enough quantity");
      const Razorpay = (window as RazorpayWindow).Razorpay;
      if (!gateway.enabled || !Razorpay) throw new Error("Online payments are unavailable. Please try again later.");
      const response = await fetch("/api/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
        source: "website", mobile, customerEmail, ...address, expectedTotal: total, whatsappCart,
        items: items.map((item) => ({ id: String(item.id), name: item.name, qty: 1, price: item.price })),
      }) });
      const data = await response.json() as { order?: { id: string }; checkout?: CheckoutDetails; paid?: boolean; needsStockReview?: boolean; error?: string };
      if (response.ok && data.order && data.paid) {
        setPaymentState(data.needsStockReview ? "stock-review" : "confirmed");
        setOrderId(data.order.id);
        setSubmitting(false);
        return;
      }
      if (!response.ok || !data.order || !data.checkout) throw new Error(data.error ?? "Unable to start payment");
      const reference = data.order.id;
      const { key, id, amount, currency } = data.checkout;
      let verifying = false;
      const checkout = new Razorpay({
        key, order_id: id, amount, currency, name: "Alpha Queen Cosmetics",
        prefill: { name: address.customerName, contact: `+91${mobile}` },
        modal: { ondismiss: () => { if (!verifying) setSubmitting(false); } },
        handler: (payment) => {
          verifying = true;
          void verifyPayment(payment, reference);
        },
      });
      checkout.open();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to start payment");
      setSubmitting(false);
    }
  };

  async function verifyPayment(payment: PaymentResult, reference: string) {
    let result: typeof paymentState = "pending";
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const response = await fetch("/api/payments/razorpay", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payment),
        });
        if (response.ok && response.status !== 202) {
          const status = await response.json() as { id?: string; needsStockReview?: boolean };
          if (status.id === reference) result = status.needsStockReview ? "stock-review" : "confirmed";
          break;
        }
        if (response.status < 500 && response.status !== 202) break;
      } catch { /* A transient failure can be retried while the webhook also processes capture. */ }
      if (attempt < 3) await new Promise((resolve) => window.setTimeout(resolve, 1800));
    }
    setPaymentState(result);
    setOrderId(reference);
    setSubmitting(false);
  }

  if (orderId) return <main className="checkout-page"><section className="checkout-success">
    <small>{paymentState === "confirmed" ? "ORDER CONFIRMED" : paymentState === "stock-review" ? "PAYMENT RECEIVED" : "VERIFICATION PENDING"}</small>
    <h1>{paymentState === "confirmed" ? "Thank you." : paymentState === "stock-review" ? "We’re checking your order." : "We’re checking your payment."}</h1>
    <p>Your order reference is <b>{orderId}</b>.</p>
    {paymentState !== "confirmed" && <p>Keep this reference and <a href="mailto:care@alphaqueenofficial.com">contact support</a> before attempting another payment.</p>}
    <div><a className="primary" href={`/your-orders#${encodeURIComponent(orderId)}`}>View &amp; track order</a><a href="/#shop">Continue shopping</a></div>
  </section></main>;

  return (
    <main className="checkout-page">
      {gateway.enabled && <Script src="https://checkout.razorpay.com/v1/checkout.js" onReady={() => setGatewayLoaded(true)} onError={() => setError("Could not load Razorpay. Please refresh and try again.")} />}
      <header className="checkout-header"><a href="/" className="logo">ALPHA QUEEN<span>cosmetics</span></a><div><b>Secure prepaid checkout</b><small>COD is not available</small></div></header>
      <section className="checkout-shell">
        <div className="checkout-flow">
          <div className="checkout-section"><span className="checkout-step">01</span><div className="checkout-section-head"><small>MOBILE LOGIN</small><h2>Continue with your mobile number</h2><p>OTP provider is not connected yet. Until activation, the number format is checked and used for the order record.</p></div><div className="mobile-entry"><span>+91</span><input aria-label="Mobile number" inputMode="numeric" maxLength={10} placeholder="10-digit mobile number" value={mobile} onChange={(event) => { setMobile(event.target.value.replace(/\D/g, "")); setMobileReady(false); }} /><button type="button" onClick={continueWithMobile}>{mobileReady ? "Number accepted ✓" : "Continue"}</button></div><div className="integration-note">OTP SMS provider not connected yet—no OTP is being sent.</div></div>

          {mobileReady && items.length > 0 && <form className="checkout-section" onSubmit={placeOrder}><span className="checkout-step">02</span><div className="checkout-section-head"><small>DELIVERY ADDRESS</small><h2>Where should we deliver?</h2><p>Fields marked * are required for courier booking and invoice details.</p></div><div className="address-grid"><label className="wide"><span>Full name *</span><input required value={address.customerName} onChange={(event) => update("customerName", event.target.value)} /></label><label className="wide"><span>Email for order confirmation *</span><input required type="email" autoComplete="email" maxLength={254} value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} /></label><label className="wide"><span>Flat / house / building *</span><input required value={address.addressLine1} onChange={(event) => update("addressLine1", event.target.value)} /></label><label className="wide"><span>Area / street *</span><input required value={address.addressLine2} onChange={(event) => update("addressLine2", event.target.value)} /></label><label className="wide"><span>Landmark</span><input value={address.landmark} onChange={(event) => update("landmark", event.target.value)} /></label><label><span>PIN code *</span><input required inputMode="numeric" minLength={6} maxLength={6} value={address.pincode} onChange={(event) => update("pincode", event.target.value.replace(/\D/g, ""))} /></label><label><span>City *</span><input required value={address.city} onChange={(event) => update("city", event.target.value)} /></label><label><span>State *</span><input required value={address.state} onChange={(event) => update("state", event.target.value)} /></label></div>{insufficientStock && <p className="form-error">One or more products are out of stock or the requested quantity is unavailable.</p>}<label className="policy-check"><input type="checkbox" required checked={policyAccepted} onChange={(event) => setPolicyAccepted(event.target.checked)} /><span>I agree that confirmed orders ordinarily cannot be cancelled and cosmetics have no change-of-mind return/refund. Damaged, defective or wrong products remain covered by the <a href="/policies" target="_blank">Return & Refund Policy</a>.</span></label>{error && <p className="form-error">{error}</p>}<button className="primary checkout-submit" disabled={submitting || !policyAccepted || insufficientStock || !gatewayLoaded}>{submitting ? "Processing payment…" : insufficientStock ? "Stock unavailable" : !gateway.enabled ? "Payments unavailable" : !gatewayLoaded ? "Loading Razorpay…" : `Pay ₹${total} →`}</button><small className="checkout-disclaimer">{gateway.testMode ? "Razorpay test mode. No real money is charged." : "Secure prepaid payment via Razorpay."}</small></form>}

          {mobileReady && items.length === 0 && <div className="checkout-section checkout-empty"><span className="checkout-step">02</span><h2>{whatsappCart ? "Your cart" : "Your cart is empty"}</h2><p>{whatsappCart ? error || "Loading your cart…" : "Add a product before entering the delivery address."}</p><a className="primary" href="/#shop">Shop products</a></div>}
          {error && !mobileReady && <p className="form-error">{error}</p>}
        </div>

        <aside className="order-summary"><small>ORDER SUMMARY</small><h2>{items.length} item{items.length === 1 ? "" : "s"}</h2>{items.length ? <>{items.map((item, index) => <div className="summary-item" key={`${item.id}-${index}`}><div className="summary-thumb">AQ</div><div><b>{item.name}</b><small>{item.size} · {(stock[item.id] ?? 0) > 0 ? `${stock[item.id]} available` : "Out of stock"}</small></div><strong>₹{item.price}</strong></div>)}<div className="summary-totals"><div><span>Subtotal</span><b>₹{subtotal}</b></div><div><span>Shipping</span><b>{shipping ? `₹${shipping}` : "FREE"}</b></div><div><span>Total</span><b>₹{total}</b></div></div></> : <p>No products in cart yet.</p>}<div className="summary-trust"><span>✓ Live stock check</span><span>✓ Prepaid orders only</span><span>✓ Order appears in admin desk</span></div></aside>
      </section>
    </main>
  );
}
