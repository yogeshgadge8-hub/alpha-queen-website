"use client";

import { useCallback, useEffect, useState } from "react";
import { salesDay, type emptySales } from "@/lib/sales-report";

type Settings = { gstRate: number; packagingPerOrder: number; courierPerOrder: number; gatewayRate: number; gatewayGstRate: number; adsPerOrder: number; softwarePerOrder: number; otherPerOrder: number };
type Analytics = {
  traffic: {visitors:number; views:number; carts:number; checkouts:number; sources:{name:string; visitors:number}[]} | null;
  generatedAt: string; settings: Settings;
  report: ReturnType<typeof emptySales> & { from: string; to: string; daily: (ReturnType<typeof emptySales> & { date: string })[] };
  totals: { totalOrders: number; paidOrders: number; pendingOrders: number; lifetimeRevenue: number; lifetimeNetProfit: number; monthOrders: number; monthPaidOrders: number; monthRevenue: number; monthNetProfit: number; availableStock: number; inventoryCostValue: number; missingCostOrders: number };
  products: Array<{ id: number; name: string; sellingPrice: number; purchaseCost: number; stock: number; lowStockThreshold: number; active: boolean; stockValue: number }>;
  integrations: { smtp: boolean; emailOtp: boolean; paymentGateway: boolean; paymentProvider: string };
};

const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value || 0);
const fields: Array<{ key: keyof Settings; label: string; suffix: string }> = [
  { key: "gstRate", label: "Product GST rate", suffix: "%" }, { key: "packagingPerOrder", label: "Packaging / paid order", suffix: "₹" },
  { key: "courierPerOrder", label: "Courier / paid order", suffix: "₹" }, { key: "gatewayRate", label: "Payment gateway rate", suffix: "%" },
  { key: "gatewayGstRate", label: "GST on gateway fee", suffix: "%" }, { key: "adsPerOrder", label: "Advertising / paid order", suffix: "₹" },
  { key: "softwarePerOrder", label: "Software / agent per order", suffix: "₹" }, { key: "otherPerOrder", label: "Other cost / paid order", suffix: "₹" },
];

export default function AnalyticsPage() {
  const [data, setData] = useState<Analytics | null>(null); const [settings, setSettings] = useState<Settings | null>(null); const [message, setMessage] = useState("Loading live business data…");
  const [period, setPeriod] = useState("month");
  const [from, setFrom] = useState(salesDay);
  const [to, setTo] = useState(salesDay);
  const [saving, setSaving] = useState(false);
  const query = new URLSearchParams(period === "custom" ? {period, from, to} : {period}).toString();
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(`/api/admin/analytics?${query}`, { cache: "no-store", signal });
      const body = await response.json() as Analytics & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Unable to load analytics");
      if (signal?.aborted) return;
      setData(body); setSettings((draft) => draft ?? body.settings); setMessage("");
    } catch (error) {
      if (!signal?.aborted) setMessage(error instanceof Error ? error.message : "Unable to load analytics");
    }
  }, [query]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    const timer = window.setInterval(() => void load(controller.signal), 30000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [load]);
  const save = async () => {
    if (!settings || saving) return;
    setSaving(true);
    try {
      const response = await fetch("/api/admin/analytics", { method:"PATCH", headers:{"content-type":"application/json"}, body:JSON.stringify(settings) });
      const body = await response.json() as { settings?: Settings; error?: string };
      if (!response.ok || !body.settings) throw new Error(body.error ?? "Unable to save costs");
      setSettings(body.settings);
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to save costs"); }
    finally { setSaving(false); }
  };
  const totals = data?.totals;
  const report = data?.report;
  const selectRange = (update: () => void) => { setData(null); setMessage("Loading sales report…"); update(); };
  return <main className="analytics-page"><header className="orders-header"><div><a href="/" className="orders-logo">ALPHA QUEEN<span>business analytics</span></a><p>Sales, revenue, profit and inventory from live orders.</p></div><div><a href="/admin/orders">Order desk</a><a href="/admin/catalog">Products & content</a><a href="/profit-calculator">Profit calculator</a></div></header>
    <section className="analytics-shell"><div className="analytics-title"><small>LIVE BUSINESS OVERVIEW</small><h1>Sales, profit & stock</h1><p>Paid ordersवर revenue आणि saved purchase/operating costsवर estimated net profit. Data दर 30 seconds refresh होतो.</p></div>{message && <div className="catalog-message">{message}</div>}
      <section className="analytics-panel" aria-label="Sales report date filters"><header><small>SALES REPORT · INDIA TIME</small><h2>Choose reporting dates</h2>
        <div className="order-filters">{[["today","Today"],["week","Last 7 days"],["month","This month"],["custom","Custom dates"]].map(([key,label]) => <button key={key} aria-pressed={period === key} className={period === key ? "active" : ""} onClick={() => { if (period !== key) selectRange(() => setPeriod(key)); }}>{label}</button>)}</div>
        {period === "custom" && <div className="analytics-settings"><label>From <input type="date" value={from} max={salesDay()} onChange={(e) => { const value = e.target.value; selectRange(() => setFrom(value)); }} /></label><label>To <input type="date" value={to} max={salesDay()} onChange={(e) => { const value = e.target.value; selectRange(() => setTo(value)); }} /></label></div>}
        {report && <p>{report.from} to {report.to} (inclusive) · grouped by order date</p>}</header>
      </section>
      {report && <>
        <section className="analytics-panel" id="traffic" aria-label="Website traffic">
          <header><small>WEBSITE TRAFFIC · IST</small><h2>Website visitors</h2>
            <p>वरील तारखांसाठी · मोजणी सुरू झाल्यापासून जास्तीत जास्त ९० दिवस. एक browser म्हणजे अंदाजे एक visitor. Admin visits वगळल्या आहेत.</p>
          </header>
          {data?.traffic ? <>
            <div className="analytics-cards" style={{gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,200px),1fr))",margin:0}}>
              {([["Unique visitors",data.traffic.visitors],["Page views",data.traffic.views],["Added to cart · visitors",data.traffic.carts],["Reached checkout · visitors",data.traffic.checkouts]] as const).map(([label,count]) =>
                <article key={label}><span style={{fontSize:14}}>{label}</span><b>{count.toLocaleString("en-IN")}</b></article>)}
            </div>
            <div style={{padding:20,fontSize:14,lineHeight:1.7}}>
              <strong>Visitors by source</strong>
              {data.traffic.sources.length ? data.traffic.sources.map(s=><div key={s.name}>{s.name} · <b>{s.visitors}</b></div>) : <div>No tracked visits in this period.</div>}
              <small>One visitor can come from multiple sources. Buy it now skips the cart. Checkout views are not payments.</small>
            </div>
          </> : <p role="status">Traffic report unavailable. Sales data is separate.</p>}
        </section>
        <div className="analytics-cards"><article><small>PAID SALES</small><b>{money(report.revenue)}</b><span>{report.paid} paid / {report.orders} orders</span></article><article><small>ESTIMATED PROFIT</small><b className={report.profit < 0 ? "loss" : ""}>{money(report.profit)}</b><span>After all costs listed below</span></article><article><small>PAYMENT PENDING</small><b>{report.pending}</b><span>Excluded from sales and profit</span></article><article><small>AVAILABLE STOCK · CURRENT</small><b>{totals?.availableStock ?? 0}</b></article></div>
        {report.missingCost > 0 && <div className="analytics-warning">{report.missingCost} paid order(s) have missing purchase costs. Estimated profit may be overstated.</div>}
        <div className="analytics-grid">
          <section className="analytics-panel"><header><h2>Cost breakdown</h2><p>Uses current saved costs and a single estimated GST rate. This is not a tax return or a record of actual invoices.</p></header><dl className="analytics-settings">{([["GST included in sales",report.gst],["Product purchase",report.productCost],["Payment fee incl. GST",report.gateway],["Packaging",report.packaging],["Courier",report.courier],["Ads",report.ads],["Software",report.software],["Other",report.other]] as const).map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{money(value)}</dd></div>)}</dl></section>
          <section className="analytics-panel"><header><h2>Daily report</h2></header><div className="analytics-table"><div className="analytics-row analytics-row--head"><span>Date (IST)</span><span>Paid</span><span>Sales</span><span>Profit</span></div>{report.daily.length ? report.daily.map((day) => <div className="analytics-row" key={day.date}><b>{day.date}</b><span>{day.paid}</span><span>{money(day.revenue)}</span><span>{money(day.profit)}</span></div>) : <p>No orders in this period.</p>}</div></section>
        </div>
      </>}
      <div className="analytics-grid"><section className="analytics-panel"><header><small>PRODUCT INVENTORY</small><h2>Available stock & value</h2><a href="/admin/catalog">Edit products, costs, images & stock →</a></header><div className="analytics-table"><div className="analytics-row analytics-row--head"><span>Product</span><span>Purchase</span><span>Stock</span><span>Stock value</span></div>{data?.products.map((product) => <div className="analytics-row" key={product.id}><span><b>{product.name}</b><small>{product.active ? "Live" : "Inactive draft"} · Selling {money(product.sellingPrice)}</small></span><span>{money(product.purchaseCost)}</span><span className={product.stock <= product.lowStockThreshold ? "stock-low" : ""}>{product.stock}</span><span>{money(product.stockValue)}</span></div>)}</div></section>
        <section className="analytics-panel"><header><small>NET PROFIT SETTINGS</small><h2>Actual operating costs</h2><p>हे costs save केल्यावर monthly आणि lifetime profit automatic बदलतो.</p></header>{settings && <div className="analytics-settings">{fields.map((field) => <label key={field.key}><span>{field.label}</span><div><i>{field.suffix}</i><input type="number" min="0" step="0.01" value={settings[field.key]} onChange={(event) => setSettings((current) => current ? { ...current, [field.key]: Number(event.target.value) || 0 } : current)} /></div></label>)}<button onClick={() => void save()}>Save costs & recalculate</button></div>}</section></div>
      <section className="analytics-integrations"><div><small>SMTP EMAIL</small><b>{data?.integrations.smtp ? "Active" : "Setup required"}</b><span>Email delivery credentials</span></div><div><small>EMAIL OTP</small><b>{data?.integrations.emailOtp ? "Active" : "Setup required"}</b><span>SMTP + secure OTP secret</span></div><div><small>PAYMENT GATEWAY</small><b>{data?.integrations.paymentGateway ? "Active" : "Setup required"}</b><span>{data?.integrations.paymentProvider ?? "Not configured"}</span></div><p>Credentials chatमध्ये पाठवू नका. Provider account तयार झाल्यावर Hostinger Environment Variablesमध्ये secrets add करायचे.</p></section>
    </section></main>;
}
