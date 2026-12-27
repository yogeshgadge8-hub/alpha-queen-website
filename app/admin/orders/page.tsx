"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Code128Barcode } from "./code128-barcode";
import { GstInvoiceBatch, ParcelPrint, PrintOrderReceipt } from "./parcel-print";
import { DirectPaymentLink, DirectSale } from "./direct-sale";
import { BookingPanel, blocked } from "./booking-panel";
import { SpeedPostImport } from "./speed-post-import";
import { WhatsAppShop } from "../../whatsapp/shop";
import { salesDay } from "@/lib/sales-report";

type OrderItem = { id: string; name: string; qty: number; price: number };
type Order = {
  delhivery?: string;
  speedPostAwb?: string;
  paymentPath?: string;
  id: string; source: "website" | "shopify" | "instagram" | "whatsapp" | "direct"; status: string; customerName: string; mobile: string; customerEmail?: string;
  addressLine1: string; addressLine2: string; landmark: string; pincode: string; city: string; state: string;
  codAdvance?: number; codCaptured?: boolean; items: OrderItem[]; subtotal: number; shipping: number; total: number; paymentStatus: "pending" | "paid"; note: string; createdAt: string;
};

const initialForm = { source: "whatsapp", customerName: "", mobile: "", addressLine1: "", addressLine2: "", landmark: "", pincode: "", city: "", state: "Maharashtra", product: "", quantity: "1", amount: "", paymentStatus: "pending", note: "" };
const indiaDate = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" });
const awaitingDispatch = (order: Order) => order.source !== "direct" && ((order.paymentStatus === "paid" && ["new", "confirmed", "packed"].includes(order.status)) || (!!order.codCaptured && ["confirmed","packed"].includes(order.status)));
const pendingPayment = (order: Order) => order.paymentStatus === "pending" && !["cancelled", "delivered", "shipped"].includes(order.status);
const filterNames: Record<string, string> = { today: "Today", dispatch: "Awaiting dispatch", pending: "Payment pending", all: "All channels", website: "Website", shopify: "Shopify", whatsapp: "WhatsApp", instagram: "Instagram", direct: "Direct sales" };


export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [form, setForm] = useState(initialForm);
  const [orderType, setOrderType] = useState<"direct" | "whatsapp" | "instagram">("direct");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [error, setError] = useState("");
  const [booking,setBooking] = useState("");
  const [filter, setFilter] = useState("today");
  const [selectedDate, setSelectedDate] = useState("");
  const [datedOrders, setDatedOrders] = useState<{ day: string; orders: Order[]; error?: string } | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const loadOrders = useCallback(async () => {
    setRefreshing(true);
    try { const response = await fetch("/api/orders", { cache: "no-store" }); const data = await response.json() as { orders?: Order[]; error?: string }; if (!response.ok) throw new Error(data.error); setOrders(data.orders ?? []); setLastUpdated(new Date()); setError(""); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Unable to load orders"); }
    finally { setLoading(false); setRefreshing(false); }
  }, []);

  useEffect(() => {
    void loadOrders();
    const timer = window.setInterval(() => void loadOrders(), 15_000);
    const refreshOnFocus = () => void loadOrders();
    window.addEventListener("focus", refreshOnFocus);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refreshOnFocus); };
  }, [loadOrders]);
  const todayDate = salesDay(lastUpdated ?? new Date());
  const reportDate = selectedDate || todayDate;
  const activeDate = filter === "date" ? reportDate : "";
  useEffect(() => {
    if (!activeDate) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/orders?date=${encodeURIComponent(activeDate)}`, { cache: "no-store", signal: controller.signal });
        const data = await response.json() as { orders?: Order[]; error?: string };
        if (!response.ok) throw new Error(data.error || "Unable to load orders for this date");
        if (!controller.signal.aborted) setDatedOrders({ day: activeDate, orders: data.orders ?? [] });
      } catch (caught) {
        if (!controller.signal.aborted) setDatedOrders({ day: activeDate, orders: [], error: caught instanceof Error ? caught.message : "Unable to load orders for this date" });
      }
    })();
    return () => controller.abort();
  }, [activeDate, lastUpdated]);
  const localDay = indiaDate.format(lastUpdated ?? new Date());
  const todayOrders = useMemo(() => orders.filter((order) => indiaDate.format(new Date(order.createdAt)) === localDay), [orders, localDay]);
  const paymentPending = useMemo(() => orders.filter(pendingPayment), [orders]);
  const dispatchPending = useMemo(() => orders.filter(awaitingDispatch), [orders]);
  const dateResult = datedOrders?.day === activeDate ? datedOrders : null;
  const visibleOrders = filter === "date" ? dateResult?.orders ?? [] : filter === "today" ? todayOrders : filter === "pending" ? paymentPending : filter === "dispatch" ? dispatchPending : filter === "all" ? orders : orders.filter((order) => order.source === filter);
  const viewLoading = filter === "date" ? !dateResult : loading;
  const viewError = filter === "date" ? dateResult?.error : error;
  const viewName = filter === "date" ? indiaDate.format(new Date(reportDate + "T00:00:00+05:30")) + " (IST) · All channels" : filterNames[filter];
  const printToday = () => {
    if (!todayOrders.length) return;
    flushSync(() => { setFilter("today"); setSelectedDate(""); });
    window.print();
  };
  const todayPaid = todayOrders.filter((order) => order.paymentStatus === "paid" && order.status !== "cancelled").reduce((sum, order) => sum + order.total, 0);
  const update = (key: keyof typeof initialForm, value: string) => setForm((current) => ({ ...current, [key]: value }));

  const addSocialOrder = async (event: FormEvent) => {
    if (orderType === "direct") { event.preventDefault(); return; }
    event.preventDefault(); setSaving(true); setError("");
    try {
      const response = await fetch("/api/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
        source: orderType, customerName: form.customerName, mobile: form.mobile, addressLine1: form.addressLine1,
        addressLine2: form.addressLine2, landmark: form.landmark, pincode: form.pincode, city: form.city, state: form.state,
        items: [{ id: "social-order", name: form.product, qty: Number(form.quantity), price: Number(form.amount) }],
        paymentStatus: form.paymentStatus, note: form.note,
      }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Unable to save order");
      setForm(initialForm); await loadOrders();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Unable to save order"); }
    finally { setSaving(false); }
  };

  const saveSpeedPost = async (id: string, awb: string) => {
    try {
      const response = await fetch("/api/orders", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, awb, action: "save-speed-post" }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Unable to save Speed Post AWB.");
      setError("");
      await loadOrders();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Unable to save Speed Post AWB."); }
  };
  const changeStatus = async (id: string, status: string) => {
    const response = await fetch("/api/orders", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, status }) });
    const data = await response.json() as { error?: string };
    if (!response.ok) { setError(data.error ?? "Unable to update status"); return; }
    setError(""); setOrders((current) => current.map((order) => order.id === id ? { ...order, status } : order));
  };
  const confirmPayment = async (id: string, collect = false) => {
    if (collect && !window.confirm(`Has the COD balance for ${id} been received in full?`)) return;
    const response = await fetch("/api/orders", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, action: collect ? "collect-cod" : "confirm-payment" }) });
    const data = await response.json() as { error?: string };
    if (!response.ok) { setError(data.error ?? "Unable to confirm payment"); return; }
    await loadOrders();
  };
  const handover = async (order: Order) => {
    if (!window.confirm(`Confirm goods for ${order.id} were handed over? Stock will be deducted.`)) return;
    setDeletingId(order.id);
    try {
      const response = await fetch("/api/orders", { method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: order.id, action: "complete-direct-handover" }) });
      if (!response.ok) throw new Error((await response.json()).error ?? "Could not save handover.");
      await loadOrders();
    } catch (e) { window.alert(e instanceof Error ? e.message : "Could not save handover."); }
    finally { setDeletingId(""); }
  };
  const cancelMistakenSale = async (order: Order) => {
    if (!window.confirm(`Cancel mistaken sale ${order.id} (₹${order.total})? Use only if no payment was received and no goods were handed over. Stock will be restored.`)) return;
    setDeletingId(order.id);
    try {
      const response = await fetch("/api/orders", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: order.id, action: "cancel-direct-sale" }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Unable to cancel this sale.");
      setOrders(current => current.map(entry => entry.id === order.id ? { ...entry, status: "cancelled" } : entry));
      await loadOrders();
    } catch (caught) { window.alert(caught instanceof Error ? caught.message : "Unable to cancel this sale."); }
    finally { setDeletingId(""); }
  };
  const removeOrder = async (order: Order) => {
    if (!window.confirm(`Delete dummy order ${order.id}? This cannot be undone.`)) return;
    setDeletingId(order.id); setError("");
    try {
      const response = await fetch("/api/orders", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: order.id }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Unable to delete order");
      setOrders((current) => current.filter((item) => item.id !== order.id));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Unable to delete order"); }
    finally { setDeletingId(""); }
  };

  return (
    <main className="orders-page">
      <header className="orders-header"><div><a href="/" className="orders-logo">ALPHA QUEEN<span>order desk</span></a><p>Website, Instagram आणि WhatsApp orders एकाच ठिकाणी.</p></div><div><a href="/admin/analytics">Analytics</a><a href="/admin/sales-register">CA Sales Register</a><a href="/admin/catalog">Products & content</a><a href="/profit-calculator">Profit calculator</a><a href="/">View store</a></div></header>
      <section className="orders-alert"><b>ADMIN ORDER DESK</b><span>Website orders इथे automatically दिसतील. Payment gateway webhook जोडल्यानंतर paid orders automatic confirm होतील; तोपर्यंत “Mark paid & confirm” वापरा. WhatsApp/Instagram orders खाली manually add करा.</span></section>
      <section className="orders-shell">
        <div className="no-print">
          <details className="social-order-form" style={{display:"block",padding:16}}>
            <summary style={{cursor:"pointer",fontWeight:700}}>WhatsApp · Share checkout link</summary>
            <p>निवड न करता पूर्ण दुकानाची लिंक पाठवा किंवा + वापरून ग्राहकाच्या कार्टप्रमाणे प्रॉडक्ट निवडा. WhatsApp मध्ये ग्राहक तपासून Send करा. त्याच ऑर्डरची पुन्हा मॅन्युअल नोंद करू नका.</p>
            <WhatsAppShop seller />
          </details>
          <div className="social-order-form" style={{ paddingBlock: "16px" }}>
            <div className="order-form-grid">
              <label className="wide"><span>Order type</span><select value={orderType} onChange={(event) => {
                const value = event.target.value;
                if (value === "direct" || value === "whatsapp" || value === "instagram") setOrderType(value);
              }}><option value="direct">Direct Sale / Hand Delivery</option><option value="whatsapp">WhatsApp order</option><option value="instagram">Instagram order</option></select></label>
            </div>
          </div>
          <div hidden={orderType !== "direct"}>
            <DirectSale onSaved={async () => { setFilter("direct"); await loadOrders(); }} />
          </div>
          {orderType !== "direct" && (
            <form className="social-order-form no-print" onSubmit={addSocialOrder}><div className="orders-title"><small>ADD SOCIAL ORDER</small><h1>{orderType === "instagram" ? "Instagram order" : "WhatsApp order"}</h1><p>Chatमध्ये आलेली customer माहिती इथे भरा; order listमध्ये save होईल.</p></div><div className="order-form-grid"><label><span>Full name *</span><input required value={form.customerName} onChange={(event) => update("customerName", event.target.value)} /></label><label><span>Mobile number *</span><input required inputMode="numeric" maxLength={10} value={form.mobile} onChange={(event) => update("mobile", event.target.value.replace(/\D/g, ""))} /></label><label className="wide"><span>Flat / house / building *</span><input required value={form.addressLine1} onChange={(event) => update("addressLine1", event.target.value)} /></label><label className="wide"><span>Area / street *</span><input required value={form.addressLine2} onChange={(event) => update("addressLine2", event.target.value)} /></label><label className="wide"><span>Landmark</span><input value={form.landmark} onChange={(event) => update("landmark", event.target.value)} /></label><label><span>PIN code *</span><input required inputMode="numeric" maxLength={6} value={form.pincode} onChange={(event) => update("pincode", event.target.value.replace(/\D/g, ""))} /></label><label><span>City *</span><input required value={form.city} onChange={(event) => update("city", event.target.value)} /></label><label><span>State *</span><input required value={form.state} onChange={(event) => update("state", event.target.value)} /></label><label className="wide"><span>Product / variant *</span><input required placeholder="Example: Body Wash 250 ml" value={form.product} onChange={(event) => update("product", event.target.value)} /></label><label><span>Quantity *</span><input required type="number" min="1" value={form.quantity} onChange={(event) => update("quantity", event.target.value)} /></label><label><span>Unit price ₹ *</span><input required type="number" min="0" value={form.amount} onChange={(event) => update("amount", event.target.value)} /></label><label><span>Payment</span><select value={form.paymentStatus} onChange={(event) => update("paymentStatus", event.target.value)}><option value="pending">Pending</option><option value="cod">COD (cash on delivery)</option><option value="paid">Paid</option></select></label><label className="wide"><span>Internal note</span><textarea rows={3} value={form.note} onChange={(event) => update("note", event.target.value)} /></label></div>{error && <p className="form-error">{error}</p>}<button className="primary" disabled={saving}>{saving ? "Saving…" : "Add order →"}</button></form>
          )}
        </div>

        <section className="orders-list">
          <div className="daily-order-summary no-print">
            <div><small>TODAY&apos;S ORDERS (IST)</small><b>{loading ? "—" : todayOrders.length}</b></div>
            <div><small>TODAY&apos;S PAID REVENUE</small><b>{loading ? "—" : `₹${todayPaid}`}</b></div>
            <div><small>PAYMENT PENDING · ALL DATES</small><b>{loading ? "—" : paymentPending.length}</b></div>
            <div><small>AWAITING DISPATCH · ALL DATES</small><b>{loading ? "—" : dispatchPending.length}</b></div>
          </div>
          <BookingPanel orders={orders} selected={booking} choose={setBooking} refresh={loadOrders}/>
          <form className="no-print order-filters daily-orders-tools" action="/api/admin/daily-orders" method="get" target="_blank" rel="noopener">
            <label>Daily orders <input type="date" name="date" value={reportDate} max={todayDate} onChange={(event) => { const day = event.target.value; if (!day || !event.target.validity.valid) return; setDatedOrders(null); setSelectedDate(day); setFilter("date"); }} required /></label>
            <button type="submit" name="mode" value="preview">Preview daily orders</button>
            <button type="submit" name="mode" value="download">Download Daily Orders PDF</button>
            <button type="submit" formAction="/api/admin/gst-invoice">Daily GST invoices — Save as PDF</button>
          </form>
          <div className="orders-toolbar no-print">
            <div><small>ORDER DESK</small><h2>Order list</h2><p>{viewLoading ? "Loading…" : viewError ? "Orders unavailable" : `${visibleOrders.length} order${visibleOrders.length === 1 ? "" : "s"}`} · {viewName}{lastUpdated ? ` · Updated ${lastUpdated.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })} IST` : ""}</p></div>
            <div className="order-filters">
              <button type="button" className="print-button" onClick={printToday} disabled={loading || Boolean(error) || !todayOrders.length}>Print today&apos;s orders (A4)</button>
              {["today", "dispatch", "pending", "all", "shopify", "website", "whatsapp", "instagram", "direct"].map((value) => <button key={value} type="button" className={filter === value ? "active" : ""} aria-pressed={filter === value} onClick={() => { setFilter(value); if (value === "today") setSelectedDate(""); }}>{filterNames[value]}</button>)}
              <button type="button" onClick={() => void loadOrders()} disabled={refreshing}>{refreshing ? "Refreshing…" : "Refresh now"}</button>
              {filter !== "today" && <button type="button" className="print-button" disabled={viewLoading || Boolean(viewError) || !visibleOrders.length} onClick={() => window.print()}>Print this list (A4)</button>}
            </div>
          </div>
          <p className="order-print-help no-print">For dispatch, choose Awaiting dispatch, then Print this list. This excludes unpaid, shipped and cancelled orders.</p>
          <GstInvoiceBatch orders={orders} />
          <ParcelPrint orders={visibleOrders.filter(awaitingDispatch)} />
          <SpeedPostImport refreshed={loadOrders} />
          {viewLoading ? <div className="orders-empty">Loading orders…</div> : viewError ? <div className="orders-empty" role="alert"><b>Unable to load orders</b><span>{viewError}</span></div> : visibleOrders.length === 0 ? <div className="orders-empty"><b>No orders in this view</b><span>{filter === "date" ? "No orders were received on this date." : "Choose another filter or refresh the list."}</span></div> : <div className="order-cards screen-order-cards">{visibleOrders.map((order) => <article className="order-card" key={order.id}><div className="order-card-head"><div><small>{new Date(order.createdAt).toLocaleString("en-IN")}</small><h3>{order.id}</h3></div><Code128Barcode value={order.id} className="screen-order-barcode" /><span className={`source source--${order.source}`}>{order.source}</span></div><div className="order-customer"><div><small>CUSTOMER</small><b>{order.customerName}</b>{order.mobile && <a href={`tel:+91${order.mobile}`}>+91 {order.mobile}</a>}{order.customerEmail && <a href={`mailto:${order.customerEmail}`}>{order.customerEmail}</a>}</div><div><small>{order.source === "direct" ? "BILLING ADDRESS" : "DELIVERY ADDRESS"}</small><p>{order.addressLine1}, {order.addressLine2}{order.landmark ? `, ${order.landmark}` : ""}<br />{order.city}, {order.state} — {order.pincode}</p></div></div><div className="order-items">{order.items.map((item, index) => <div key={`${item.id}-${index}`}><span>{item.qty} × {item.name}</span><b>₹{item.qty * item.price}</b></div>)}{order.source !== "direct" && <div><span>Shipping</span><b>{order.shipping ? `₹${order.shipping}` : "FREE"}</b></div>}<div className="order-total"><span>Total</span><b>₹{order.total}</b></div></div><div className="order-card-foot"><span className={order.paymentStatus === "paid" ? "paid" : "pending"}>{order.status === "cancelled" ? "cancelled" : order.paymentStatus}</span>{order.delhivery ? <p>{order.delhivery==="pending" ? "Check booking in Delhivery One before dispatch" : <a target="_blank" rel="noopener" href={"https://www.delhivery.com/track/package/"+order.delhivery}>Delhivery AWB: {order.delhivery}</a>}</p> : order.source!=="direct" && !order.speedPostAwb && !["cancelled","shipped","delivered"].includes(order.status) && <div className="no-print"><button type="button" className="aq-book-link" onClick={()=>{setBooking(order.id);document.getElementById("courier-booking")?.scrollIntoView()}}>Courier Booking</button><p>{blocked(order)}</p></div>}
{order.codAdvance && <p>COD · Fee ₹{order.shipping} · Advance ₹{order.codAdvance} {order.codCaptured ? "received" : "pending"} · {order.paymentStatus==="paid" ? "Collected" : order.status==="cancelled" || order.status==="new" ? "Hold — check payment and refund" : `Balance ₹${order.total-order.codAdvance}`}</p>}<div className="order-actions no-print">{order.codCaptured && order.status==="delivered" && order.paymentStatus==="pending" && <button onClick={()=>void confirmPayment(order.id,true)}>Confirm COD collected</button>}{order.paymentStatus === "paid" && order.status !== "cancelled" && (order.source !== "direct" || order.status === "delivered") && <PrintOrderReceipt order={order} />}{order.source === "direct" && order.paymentStatus === "paid" && order.status === "confirmed" && <button type="button" disabled={deletingId === order.id} onClick={() => void handover(order)}>Mark handed over</button>}{order.paymentPath && <DirectPaymentLink path={order.paymentPath} />}{!order.codAdvance && order.source !== "direct" && order.paymentStatus === "pending" && <button onClick={() => void confirmPayment(order.id)}>Mark paid & confirm</button>}{order.source === "direct" && order.status === "delivered" && !order.note.startsWith("Payment: Razorpay.") && <button type="button" className="delete-order-button" disabled={deletingId === order.id} onClick={() => void cancelMistakenSale(order)}>{deletingId === order.id ? "Cancelling…" : "Cancel mistaken sale"}</button>}{order.source !== "direct" && <>{order.source !== "shopify" && <button className="delete-order-button" disabled={deletingId === order.id} onClick={() => void removeOrder(order)}>{deletingId === order.id ? "Deleting…" : "Delete dummy"}</button>}<label><small>STATUS</small><select value={order.status} onChange={(event) => void changeStatus(order.id, event.target.value)}>{["new", "confirmed", "packed", "shipped", "delivered", "cancelled"].map((status) => <option value={status} key={status}>{status}</option>)}</select></label></>}</div></div>{order.speedPostAwb ? <p>India Post Speed Post: <strong>{order.speedPostAwb}</strong></p> : order.source !== "direct" && ["packed", "shipped", "delivered"].includes(order.status) && <form className="no-print" onSubmit={(event) => { event.preventDefault(); const awb = new FormData(event.currentTarget).get("awb"); void saveSpeedPost(order.id, String(awb ?? "")); }}><label>Speed Post AWB <input name="awb" required pattern="[A-Za-z]{2}[0-9]{9}[Ii][Nn]" maxLength={13} placeholder="Article number from receipt" /></label> <button type="submit">Save Speed Post AWB</button></form>}{order.note && <p className="order-note">Note: {order.note}</p>}</article>)}</div>}
          {visibleOrders.length > 0 && <section className="print-order-sheet" aria-hidden="true"><header><div><b>ALPHA QUEEN</b><span>ORDER LIST</span></div><p>{viewName} · {visibleOrders.length} orders<br />Printed {new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p></header><table><thead><tr><th>Order / barcode</th><th>Customer</th><th>Delivery address</th><th>Items</th><th>Amount / status</th></tr></thead><tbody>{visibleOrders.map((order) => <tr key={`print-${order.id}`}><td><Code128Barcode value={order.id} className="print-order-barcode" /><span>{new Date(order.createdAt).toLocaleString("en-IN")}</span><em>{order.source}</em></td><td><b>{order.customerName}</b><span>+91 {order.mobile}</span></td><td>{order.addressLine1}, {order.addressLine2}{order.landmark ? `, ${order.landmark}` : ""}, {order.city}, {order.state} — <b>{order.pincode}</b></td><td>{order.items.map((item, index) => <span key={`print-${item.id}-${index}`}>{item.qty} × {item.name}</span>)}</td><td><b>₹{order.total}</b><span>Shipping: {order.shipping ? `₹${order.shipping}` : "FREE"}</span><em>{order.paymentStatus} · {order.status}</em></td></tr>)}</tbody></table><footer>No COD · Prepaid orders only · alphaqueenofficial.com</footer></section>}
        </section>
      </section>
    </main>
  );
}
