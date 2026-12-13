import type { RowDataPacket } from "mysql2/promise";
import { requireAdmin } from "@/db/admin-auth";
import { database } from "@/db/mysql";

export const dynamic = "force-dynamic";

export default async function OrderWorkers({searchParams}:{searchParams:Promise<{saved?:string; error?:string}>}) {
  await requireAdmin("/admin/order-workers");
  const q = await searchParams;
  const [workers] = await database().query<RowDataPacket[]>(`SELECT a.id,a.username,w.disabled FROM order_workers w JOIN admins a ON a.id=w.admin_id ORDER BY a.username`);
  return <main className="orders-page"><header className="orders-header"><h1>Worker access</h1><a href="/admin/orders">Order Desk</a></header>
    <section className="social-order-form" style={{maxWidth:680,margin:"24px auto"}}>
      <p>Workers can view orders, record unpaid manual orders and update dispatch. Payments, tax invoice issuance, sales exports, product settings and staff management stay owner-only.</p>
      {q.saved && <p role="status">Worker access updated.</p>}
      {q.error && <p role="alert">Could not update access. Use a unique username and a password of 12–128 characters.</p>}
      <form method="post" action="/api/admin/order-workers">
        <input type="hidden" name="action" value="create" />
        <div className="order-form-grid"><label>Username<input name="username" autoComplete="off" pattern="[A-Za-z0-9._\-]{4,40}" required /></label>
          <label>Worker password<input type="password" name="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label></div>
        <button className="primary">Create worker</button>
      </form>
      {workers.map(w=><form key={String(w.id)} method="post" action="/api/admin/order-workers">
        <input type="hidden" name="action" value="disable" /><input type="hidden" name="workerId" value={String(w.id)} />
        <p>{w.username} · {w.disabled ? "Disabled" : "Active"} {!w.disabled && <button>Disable access</button>}</p>
      </form>)}
    </section></main>;
}
