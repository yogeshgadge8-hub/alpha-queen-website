import { requireAdmin } from "@/db/admin-auth";
import { salesDay } from "@/lib/sales-report";

export const dynamic = "force-dynamic";
export const metadata = { title: "CA Sales Register - Alpha Queen" };

export default async function SalesRegisterPage() {
  await requireAdmin("/admin/sales-register");
  const latest = salesDay().slice(0,7);
  return <main className="orders-page">
    <header className="orders-header"><div><a href="/admin/orders" className="orders-logo">ALPHA QUEEN<span>sales register</span></a></div>
      <div><a href="/admin/orders">Order Desk</a><a href="/admin/analytics">Analytics</a></div></header>
    <section className="social-order-form" style={{maxWidth:760,margin:"30px auto"}}>
      <div className="orders-title"><small>CA REPORTS · INDIA TIME</small><h1>Monthly Sales Register</h1>
        <p>Download GST invoice numbers, dates, sales channels, taxable values, CGST, SGST, IGST and invoice totals.</p></div>
      <form action="/api/admin/sales-register" method="get" target="_blank" rel="noopener">
        <div className="order-form-grid"><label><span>Report month</span><input name="month" type="month" defaultValue={latest} min="2000-01" max={latest} required /></label></div>
        <p>Issued and cancelled invoices are grouped by invoice date. Paid orders without an invoice appear separately by order date, without estimated GST. The current month is month-to-date.</p>
        <div className="order-filters"><button className="primary" name="format" value="preview">Preview sales report</button>
          <button name="format" value="pdf">Download PDF</button>
          <button name="format" value="csv">Download CSV</button>
          <button formAction="/api/admin/gst-invoice">All tax invoices — Save as PDF</button></div>
        <p>For invoice copies, open the monthly bundle and click Print / Save as PDF. In the print window choose Save as PDF. Cancelled copies are marked; orders without issued invoices are not included.</p>
      </form>
    </section>
  </main>;
}
