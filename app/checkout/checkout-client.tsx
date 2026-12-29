"use client";

import { comboSaving, newYearCode } from "@/lib/new-year";
import { OfferClock } from "../offer-clock";
import { useCallback } from "react";
import { checkoutQuote, codAvailable } from "@/lib/cod";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { customerLanguageEnabled, resolveCustomerLocale, storefrontLocaleCookie, type CustomerLocale } from "@/lib/storefront-locale";
import { customerMessage } from "@/lib/customer-messages";
import type { Product } from "@/lib/catalog";
import { productCover } from "@/lib/product-cover";
import { guestCartKey, readGuestCart } from "@/lib/guest-cart";
import { whatsAppOrderHelp } from "@/lib/order-support";
import { trackMeta } from "../meta-landing-pixel";

type CheckoutCatalog = { products?: Product[]; catalog?: { productId: number; stock: number; media?: { type: string; url: string }[] }[] };

function SummaryThumb({ src }: { src?: string }) {
  const [failedSource, setFailedSource] = useState<string>();
  return <div className="summary-thumb" aria-hidden="true">
    {src && src !== failedSource ? <img src={src} alt="" width={52} height={52} onError={() => setFailedSource(src)} /> : "AQ"}
  </div>;
}

type Address = { customerName: string; addressLine1: string; addressLine2: string; landmark: string; pincode: string; city: string; state: string };
const blankAddress: Address = { customerName: "", addressLine1: "", addressLine2: "", landmark: "", pincode: "", city: "", state: "Maharashtra" };
const savedDeliveryKey = "alphaqueen.checkout.delivery.v1";
const deliveryFields = Object.keys(blankAddress) as (keyof Address)[];
type Card = {name?:string[]; tel?:string[]; email?:string[]; address?:{addressLine?:string[]; city?:string; region?:string; postalCode?:string; country?:string}[]};
type Picker = {getProperties:()=>Promise<string[]>;select:(keys:string[],options:{multiple:false})=>Promise<Card[]>};
const picker = () => (navigator as Navigator & {contacts?:Picker}).contacts;
function normalizePhone(value:string) {
  return value.replace(/\D/g,"").replace(/^(?:91|0)(?=\d{10}$)/,"");
}

type CheckoutDetails = { key: string; id: string; amount: number; currency: string };
type PaymentResult = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayWindow = Window & { Razorpay?: new (options: {
  key: string; order_id: string; amount: number; currency: string; name: string;
  prefill: { name: string; contact: string }; handler: (payment: PaymentResult) => void;
  modal: { ondismiss: () => void };
}) => { open(): void } };

type CartSeed = {
  ids: number[] | null; token?: string; guest: boolean; products: Product[];
  stock: Record<number, number>; photos: Record<number, string>;
  gateway: { enabled:boolean; testMode:boolean };
};

export default function CheckoutClient({seed}: {seed: CartSeed}) {
  const [locale, setLocale] = useState<CustomerLocale>("en");
  useEffect(() => {
    if (!customerLanguageEnabled) return;
    const saved = document.cookie.split("; ").find((part) => part.startsWith(storefrontLocaleCookie + "="))?.split("=")[1];
    const next = resolveCustomerLocale(saved, navigator.languages.join(","));
    const frame = requestAnimationFrame(() => setLocale(next));
    return () => cancelAnimationFrame(frame);
  }, []);
  const t = (key: Parameters<typeof customerMessage>[1], english: string) => customerMessage(locale, key, english);
  const [ids, setIds] = useState<number[]>(seed.ids ?? []);
  const [mobile, setMobile] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const whatsappCart = seed.token;
  const fromGuestCart = seed.guest;
  const [address, setAddress] = useState<Address>(blankAddress);
  const [rememberAddress, setRememberAddress] = useState(false);
  const [compact,setCompact] = useState(false);
  const [canPick,setCanPick] = useState(false);
  const [hint,setHint] = useState("");
  const [keys,setKeys] = useState<string[]>([]);
  useEffect(()=>{
    const api = picker();
    if (!api?.getProperties) return;
    void api.getProperties().then(props=>{
      const supported = ["name","tel","email","address"].filter(k=>props.includes(k));
      setKeys(supported);
      setCanPick(supported.includes("address"));
    }).catch(()=>{});
  },[]);
  async function pickAddress() {
    try {
      const [card] = await picker()!.select(keys,{multiple:false});
      if (!card) return;
      const entry = card.address?.find(a=>!a.country || /^(in|india)$/i.test(a.country));
      const [line,...rest] = entry?.addressLine ?? [];
      setAddress(a=>({...a,customerName:card.name?.[0]||a.customerName,
        addressLine1:line||"",addressLine2:rest.join(", "),landmark:"",
        city:entry?.city||"",state:entry?.region||"",pincode:entry?.postalCode||""}));
      setMobile(normalizePhone(card.tel?.[0]||""));
      setCustomerEmail(card.email?.[0]||"");
      setHint("Review the selected details and fill any missing fields.");
    } catch { setHint("No contact imported. Enter your details below."); }
  }
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(savedDeliveryKey) ?? "null");
      if (!saved || !Number.isFinite(saved.expires) || saved.expires <= Date.now()) {
        if (saved) localStorage.removeItem(savedDeliveryKey);
        return;
      }
      const restored = { ...blankAddress };
      for (const field of deliveryFields) {
        if (typeof saved.address?.[field] === "string") restored[field] = saved.address[field].slice(0, 256);
      }
      setAddress(restored);
      setMobile(typeof saved.mobile === "string" ? saved.mobile.replace(/\D/g, "").slice(0, 10) : "");
      setCustomerEmail(typeof saved.customerEmail === "string" ? saved.customerEmail.slice(0, 254) : "");
      setRememberAddress(true);
      setCompact(Boolean(restored.customerName && restored.addressLine1 && restored.addressLine2 &&
        restored.city && restored.state && /^[1-9]\d{5}$/.test(restored.pincode) &&
        /^\d{10}$/.test(saved.mobile) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(saved.customerEmail)));
    } catch { /* Checkout still works without browser storage. */ }
  }, []);

  function forgetAddress(clearForm: boolean) {
    setCompact(false);
    try { localStorage.removeItem(savedDeliveryKey); } catch { /* Storage unavailable. */ }
    setRememberAddress(false);
    if (clearForm) {
      setAddress({ ...blankAddress });
      setMobile("");
      setCustomerEmail("");
    }
  }
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const displayedError = !error || locale === "en" ? error
    : error === "Enter a valid 10-digit mobile number" ? t("invalidMobile", error)
    : error === "Could not load Razorpay. Please refresh and try again." ? t("loadRazorpayError", error)
    : /stock|quantity/i.test(error) ? t("stockError", error)
    : /payments are unavailable/i.test(error) ? t("paymentsUnavailable", error)
    : t("paymentError", error);
  const [orderId, setOrderId] = useState("");
  const [paymentState, setPaymentState] = useState<"confirmed" | "pending" | "stock-review">("confirmed");
  const gateway = seed.gateway;
  const [gatewayLoaded, setGatewayLoaded] = useState(false);
  const [loadFailed,setLoadFailed] = useState(false);
  const [attempt,setAttempt] = useState(0);
  useEffect(()=>{
    if (!gateway.enabled || gatewayLoaded) return;
    const ready = () => typeof (window as RazorpayWindow).Razorpay === "function";
    if (ready()) { setGatewayLoaded(true); return; }
    const tag = document.createElement("script");
    tag.src = "https://checkout.razorpay.com/v1/checkout.js";
    tag.async = true;
    const check = () => {
      if (ready()) {
        setGatewayLoaded(true);
        setLoadFailed(false);
      }
    };
    const fail = () => { if (ready()) check(); else setLoadFailed(true); };
    const timeout = window.setTimeout(fail,12000);
    tag.onload = check;
    tag.onerror = fail;
    document.head.appendChild(tag);
    window.addEventListener("pageshow",check);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("pageshow",check);
      tag.onload = tag.onerror = null;
      if (!ready()) tag.remove();
    };
  },[gateway.enabled,gatewayLoaded,attempt]);
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [stock, setStock] = useState(seed.stock);
  const [photos, setPhotos] = useState(seed.photos);
  const [storeProducts, setStoreProducts] = useState(seed.products);

  useEffect(() => {
    if (seed.ids === null) setIds(readGuestCart());
    const loadStock = async () => {
      const response = await fetch("/api/catalog", { cache: "no-store" });
      if (!response.ok) return;
      const data: CheckoutCatalog = await response.json();
      if (!Array.isArray(data.products) || !data.products.length || !Array.isArray(data.catalog) || !data.catalog.length) return;
      const catalog = data.catalog;
      setStoreProducts(data.products);
      setStock(Object.fromEntries(catalog.map((item) => [item.productId, item.stock])));
      setPhotos(Object.fromEntries(catalog.flatMap(({ productId, media }) => {
        const url = productCover(productId)?.url ?? media?.find((item) => item.type === "image" && item.url)?.url;
        return url ? [[productId, url]] : [];
      })));
    };
    const refresh = () => void loadStock().catch(() => {});
    const timer = window.setInterval(refresh, 30_000); return () => window.clearInterval(timer);
  }, [seed.ids]);

  const items = useMemo(() => ids.map((id) => storeProducts.find((product) => product.id === id)).filter((product): product is Product => Boolean(product)), [ids, storeProducts]);
  const [code, setCode] = useState("");
  const [expired,setExpired] = useState(false);
  const expire = useCallback(()=>{
    setExpired(true);
    setPolicyAccepted(false);
  },[]);
  const gross = items.reduce((sum, item) => sum + item.price, 0);
  const availableSaving = items.reduce((sum, item) => sum + comboSaving(item.id, item.price), 0);
  const offerCode = !expired && availableSaving && code.trim() === newYearCode ? newYearCode : "";
  const saving = offerCode ? availableSaving : 0;
  const subtotal = gross - saving;
  const [selectedCod,setCod] = useState(false);
  const eligible = codAvailable(address.pincode) && subtotal > 100;
  useEffect(()=>{if (!eligible && selectedCod) {setCod(false);setPolicyAccepted(false)}},[eligible, selectedCod]);
  const cod = eligible && selectedCod;
  const { fee: shipping, advance, balance } = checkoutQuote(subtotal,items.length,cod);
  const total = subtotal + shipping;
  const cartCounts = ids.reduce<Record<number, number>>((counts, id) => ({ ...counts, [id]: (counts[id] ?? 0) + 1 }), {});
  const insufficientStock = Object.entries(cartCounts).some(([id, quantity]) => (stock[Number(id)] ?? 0) < quantity);

  const clearPurchasedCart = () => {
    if (!fromGuestCart) return;
    try {
      if (JSON.stringify(readGuestCart()) === JSON.stringify(ids)) localStorage.removeItem(guestCartKey);
    } catch { /* Payment success does not depend on browser storage. */ }
  };

  const update = (key: keyof Address, value: string) => setAddress((current) => ({ ...current, [key]: value }));

  const placeOrder = async (event: FormEvent) => {
    if ((event.nativeEvent as SubmitEvent).submitter?.getAttribute("name")==="secure" && !submitting && !insufficientStock) return;
    if (!policyAccepted) { event.preventDefault(); return; }
    event.preventDefault(); setSubmitting(true); setError("");
    const fields = new FormData(event.currentTarget as HTMLFormElement);
    const mobile = String(fields.get("mobile") ?? "").trim();
    const customerEmail = String(fields.get("customerEmail") ?? "").trim();
    const address = Object.fromEntries(deliveryFields.map((key) => [key, String(fields.get(key) ?? "").trim()])) as Address;
    try {
      if (!/^\d{10}$/.test(mobile)) throw new Error("Enter a valid 10-digit mobile number");
      if (items.length !== ids.length || !items.length) throw new Error("One or more products are unavailable. Return to the cart to review it.");
      if (insufficientStock) throw new Error("One or more products are out of stock or do not have enough quantity");
      const Razorpay = (window as RazorpayWindow).Razorpay;
      if (!gateway.enabled || !Razorpay) throw new Error("Online payments are unavailable. Please try again later.");
      const response = await fetch("/api/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
        source: "website", offerCode, cod, codConsent:fields.get("codConsent")==="yes", mobile, customerEmail, ...address, expectedTotal: total, whatsappCart,
        items: items.map((item) => ({ id: String(item.id), name: item.name, qty: 1, price: item.price })),
      }) });
      const data = await response.json() as { order?: { id: string }; checkout?: CheckoutDetails; paid?: boolean; needsStockReview?: boolean; error?: string };
      if (response.ok && data.order && (data.paid || data.checkout) && rememberAddress) {
        try {
          localStorage.setItem(savedDeliveryKey, JSON.stringify({ address, mobile, customerEmail, expires: Date.now() + 30 * 86400000 }));
        } catch { /* Checkout still works without browser storage. */ }
      }
      if (response.ok && data.order && data.paid) {
        clearPurchasedCart();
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
          void verifyPayment(payment, reference, !gateway.testMode && currency === "INR" ? amount : 0);
        },
      });
      checkout.open();
      if (!gateway.testMode && currency === "INR") trackMeta("InitiateCheckout", { value: amount / 100, currency: "INR" });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to start payment");
      setSubmitting(false);
    }
  };

  async function verifyPayment(payment: PaymentResult, reference: string, amount: number) {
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
    if (result !== "pending") {
      clearPurchasedCart();
      if (amount > 0) trackMeta("Purchase", { value: amount / 100, currency: "INR" }, reference);
    }
    setOrderId(reference);
    setSubmitting(false);
  }

  if (orderId) return <main className="checkout-page" lang={locale}><section className="checkout-success">
    <small>{paymentState === "confirmed" ? t("orderConfirmed", "ORDER CONFIRMED") : paymentState === "stock-review" ? t("paymentReceived", "PAYMENT RECEIVED") : t("verification", "VERIFICATION PENDING")}</small>
    <h1>{paymentState === "confirmed" ? t("thanks", "Thank you.") : paymentState === "stock-review" ? t("checkingOrder", "We’re checking your order.") : t("checkingPayment", "We’re checking your payment.")}</h1>
    <p>{t("reference", "Your order reference is")} <b>{orderId}</b>.</p>
    {paymentState !== "confirmed" && <p>{t("keepReference", "Keep this reference and ")}<a href="mailto:care@alphaqueenofficial.com">{t("support", "contact support")}</a>{locale === "en" ? " before attempting another payment." : "."}</p>}
    <div><a className="primary" href={`/your-orders#${encodeURIComponent(orderId)}`}>{t("track", "View & track order")}</a><a href={whatsAppOrderHelp(orderId)} target="_blank" rel="noopener noreferrer">Ask about this order on WhatsApp</a><a href="/#shop">{t("continueShop", "Continue shopping")}</a></div>
  </section></main>;

  return (
    <main className="checkout-page" lang={locale}>
      <header className="checkout-header"><a href="/" className="logo">ALPHA QUEEN<span>cosmetics</span></a><div><b>{cod ? "Cash on delivery" : t("secure", "Secure prepaid checkout")}</b><small>{process.env.NEXT_PUBLIC_COD_PINCODES ? "COD at selected PIN codes" : t("noCod", "COD is not available")}</small></div></header>
      <section className="checkout-shell">
        <div className="checkout-flow">

          {items.length > 0 && <form onInvalidCapture={event=>{if((event.target as HTMLInputElement).name)setCompact(false)}} method="post" action="/checkout/secure" className="checkout-section" onSubmit={placeOrder}><input type="hidden" name="items" value={ids.join(",")} /><input type="hidden" name="total" value={total}/>{whatsappCart && <input type="hidden" name="wa" value={whatsappCart}/>}<span className="checkout-step">01</span><div className="checkout-section-head"><small>{t("delivery", "DELIVERY ADDRESS")}</small><h2>{t("where", "Where should we deliver?")}</h2><p>{t("required", "No login or OTP needed. Enter your contact and delivery details.")}</p></div><section style={{padding:16,marginTop:12,background:"#f2eee7",lineHeight:1.5,overflowWrap:"anywhere"}}><strong>Fast Checkout</strong>{compact ? <><p>{address.customerName} · {mobile}<br/>{address.addressLine1}, {address.addressLine2}, {address.landmark} {address.city}, {address.state} – {address.pincode}<br/>{customerEmail}</p><button type="button" style={{padding:10,textDecoration:"underline"}} onClick={()=>setCompact(false)}>Change address</button></> : <><p>Fill in your details once and select Remember below for faster checkout in this browser.</p>{canPick && <button type="button" className="primary" onClick={pickAddress}>Use my contact card</button>}{hint && <p role="status">{hint}</p>}</>}</section><div className="address-grid" style={compact ? {display:"none"} : undefined}><label className="wide"><span>{t("mobileField", "Mobile number *")}</span><input required type="tel" inputMode="numeric" name="mobile" autoComplete="tel" pattern="[0-9]{10}" placeholder="10-digit mobile number" value={mobile} onChange={(event) => setMobile(normalizePhone(event.target.value))} /></label><label className="wide"><span>{t("name", "Full name *")}</span><input required name="customerName" autoComplete="name" value={address.customerName} onChange={(event) => update("customerName", event.target.value)} /></label><label className="wide"><span>{t("email", "Email for order confirmation *")}</span><input required type="email" name="customerEmail" autoComplete="email" maxLength={254} value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} /></label><label className="wide"><span>{t("house", "Flat / house / building *")}</span><input required name="addressLine1" autoComplete="address-line1" value={address.addressLine1} onChange={(event) => update("addressLine1", event.target.value)} /></label><label className="wide"><span>{t("street", "Area / street *")}</span><input required name="addressLine2" autoComplete="address-line2" value={address.addressLine2} onChange={(event) => update("addressLine2", event.target.value)} /></label><label className="wide"><span>{t("landmark", "Landmark")}</span><input name="landmark" autoComplete="off" value={address.landmark} onChange={(event) => update("landmark", event.target.value)} /></label><label><span>{t("pin", "PIN code *")}</span><input required inputMode="numeric" minLength={6} maxLength={6} name="pincode" autoComplete="postal-code" pattern="[1-9][0-9]{5}" value={address.pincode} onChange={(event) => update("pincode", event.target.value.replace(/\D/g, ""))} /></label><label><span>{t("city", "City *")}</span><input required name="city" autoComplete="address-level2" value={address.city} onChange={(event) => update("city", event.target.value)} /></label><label><span>{t("state", "State *")}</span><input required name="state" autoComplete="address-level1" value={address.state} onChange={(event) => update("state", event.target.value)} /></label></div>{/^[1-9]\d{5}$/.test(address.pincode) && <p>Need delivery availability or an estimate before paying? <a href={`https://wa.me/919226313693?text=${encodeURIComponent("Hello Alpha Queen, can you confirm delivery availability and estimated delivery for PIN " + address.pincode + "?")}`} target="_blank" rel="noopener noreferrer">Check this PIN on WhatsApp</a>.</p>}<label className="policy-check"><input type="checkbox" checked={rememberAddress} onChange={(event) => { if (event.target.checked) setRememberAddress(true); else forgetAddress(false); }} /><span>Remember my delivery details for 30 days in this browser. Do not use on a shared device.</span></label>{rememberAddress && <button type="button" onClick={() => forgetAddress(true)}>Clear saved delivery details</button>}<p><a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a></p>{insufficientStock && <p className="form-error">{t("stockError", "One or more products are out of stock or the requested quantity is unavailable.")}</p>}<input type="hidden" name="offerCode" value={offerCode}/>
{expired && code.trim()===newYearCode && <p role="alert">New Year offer ended. Please review your updated total.</p>}
{!expired && availableSaving > 0 && <div style={{background:"#e4f5ed",padding:16,borderRadius:12,marginBlock:16,lineHeight:1.6}}>
  <OfferClock onExpire={expire}/>
  <label>New Year offer · ₹100 off each skincare combo
    <input placeholder="Enter 2027" inputMode="numeric" autoComplete="off" disabled={submitting}
      value={code} onChange={e=>{setCode(e.target.value);setPolicyAccepted(false)}}
      onKeyDown={e=>{if(e.key==="Enter")e.preventDefault()}}/>
  </label>
  <div role="status">{saving ? <strong>✓ {offerCode} applied · You save ₹{saving} · Subtotal ₹{subtotal}</strong> :
    <button type="button" disabled={submitting} onClick={()=>{setCode(newYearCode);setPolicyAccepted(false)}}>Apply {newYearCode} · Save ₹{availableSaving}</button>}</div>
  {code.trim() && !saving && <small>Code not applied. Enter {newYearCode} or clear the field.</small>}
</div>}
{eligible && <fieldset disabled={submitting} style={{margin:"18px 0",padding:16,lineHeight:1.6}}><legend>Payment method</legend>
<label><input type="radio" name="cod" value="no" checked={!cod} onChange={()=>{setCod(false);setPolicyAccepted(false)}}/> Prepaid · ₹{subtotal}</label><br/>
<label><input type="radio" name="cod" value="yes" checked={cod} onChange={()=>{setCod(true);setPolicyAccepted(false)}}/> Cash on delivery · ₹50 extra per pack</label>
{cod && <><p>₹{subtotal} + ₹{shipping} COD fee = ₹{total}</p><strong>Pay ₹150 now · ₹{balance} on delivery</strong>
<label className="policy-check"><input required type="checkbox" name="codConsent" value="yes"/><span>The advance is part of the total. For cancellations contact care@alphaqueenofficial.com. If cancelled, the advance is refundable. No cancellation fee.</span></label></>}</fieldset>}
<label className="policy-check" style={{borderColor:policyAccepted?"#68815f":"#aa6d35"}}><input style={{width:22,height:22}} type="checkbox" name="consent" value="yes" required checked={policyAccepted} onChange={(event) => setPolicyAccepted(event.target.checked)} /><span style={{fontSize:13}}>{cod ? "I agree to the COD terms and the " : t("policyBefore", "I agree that confirmed orders ordinarily cannot be cancelled and cosmetics have no change-of-mind return/refund. Damaged, defective or wrong products remain covered by the ")}<a href="/policies" target="_blank">{t("policy", "Return & Refund Policy")}</a>.</span></label>{!policyAccepted && <p role="status" style={{fontSize:14,marginTop:10}}>To pay, review and tick the return policy checkbox above. पेमेंटसाठी वरील अटी वाचून सहमती द्या.</p>}{error && <p className="form-error">{displayedError}</p>}{gateway.enabled && !gatewayLoaded && <div role="status" style={{marginTop:16,lineHeight:1.5}}>{loadFailed ? <><p>Razorpay did not load. Your details are still here.</p><button type="button" className="primary" onClick={()=>{setLoadFailed(false);setAttempt(n=>n+1)}}>Retry Razorpay</button></> : null}<p style={{fontSize:13}}>If payment keeps loading, use the button below. पेमेंट अडकल्यास खालील बटण दाबा.</p>{!insufficientStock && <button type="submit" name="secure" value="yes" className="primary" style={{marginTop:10,background:"#18543b"}}>Continue to secure payment · ₹{advance} →</button>}</div>}<button className="primary checkout-submit" hidden={gateway.enabled && !gatewayLoaded} style={gateway.enabled && !gatewayLoaded?{display:"none"}:undefined} disabled={submitting || insufficientStock || !gatewayLoaded}>{submitting ? t("processingPay", "Processing payment…") : insufficientStock ? t("stockUnavailable", "Stock unavailable") : !gateway.enabled ? t("paymentsUnavailable", "Payments unavailable") : loadFailed && !gatewayLoaded ? "Payment not loaded" : !gatewayLoaded ? t("loadingGateway", "Loading Razorpay…") : `${t("pay", "Pay")} ₹${advance} →`}</button><small className="checkout-disclaimer">{gateway.testMode ? t("testMode", "Razorpay test mode. No real money is charged.") : cod ? "Advance via Razorpay" : t("secureGateway", "Secure prepaid payment via Razorpay.")}</small></form>}

          {items.length === 0 && <div className="checkout-section checkout-empty"><span className="checkout-step">01</span><h2>{whatsappCart ? t("yourCart", "Your cart") : t("emptyCart", "Your cart is empty")}</h2><p>{whatsappCart ? displayedError || t("loadingCart", "Loading your cart…") : t("addProduct", "Add a product before entering the delivery address.")}</p><a className="primary" href="/#shop">{t("shop", "Shop products")}</a></div>}
          {error && items.length === 0 && !whatsappCart && <p className="form-error">{displayedError}</p>}
        </div>

        <aside className="order-summary"><small>{t("summary", "ORDER SUMMARY")}</small><h2>{items.length} {t("items", items.length === 1 ? "item" : "items")}</h2>{items.length ? <>{items.map((item, index) => <div className="summary-item" key={`${item.id}-${index}`}><SummaryThumb src={photos[item.id]} /><div><b>{item.name}</b><small>{item.size} · {(stock[item.id] ?? 0) > 0 ? `${stock[item.id]} ${t("available", "available")}` : t("out", "Out of stock")}</small></div><strong>₹{item.price}</strong></div>)}<div className="summary-totals"><div><span>{t("subtotal", "Subtotal")}</span><b>₹{gross}</b></div>{saving > 0 && <div><span>New Year · {offerCode}</span><b>−₹{saving}</b></div>}<div><span>{cod ? "COD fee" : t("shipping", "Shipping")}</span><b>{shipping ? `₹${shipping}` : t("free", "FREE")}</b></div><div><span>{t("total", "Total")}</span><b>₹{total}</b></div></div></> : <p>{t("noItems", "No products in cart yet.")}</p>}<div className="summary-trust"><span>{t("stockCheck", "✓ Live stock check")}</span><span>{cod ? "₹150 advance" : "✓ Prepaid payment"}</span><span>{t("adminDesk", "✓ Order appears in admin desk")}</span></div></aside>
      </section>
    </main>
  );
}
