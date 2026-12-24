import type { RowDataPacket } from "mysql2/promise";
import { currentAdmin } from "@/db/admin-auth";
import { database, ensureSchema } from "@/db/mysql";
import { dailyOrdersPdf, orderPaymentLabel } from "@/lib/daily-orders-pdf";
import { reportRange, salesDay } from "@/lib/sales-report";

export const dynamic = "force-dynamic";
const escape = (value: unknown) => String(value).replace(/[&<>"']/g, c =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]!);

export async function GET(request: Request) {
  const headers = { "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff" };
  if (!await currentAdmin()) return Response.json({error:"Admin login required"},{status:401,headers});
  const query = new URL(request.url).searchParams;
  const day = query.get("date") ?? salesDay();
  try { reportRange(new URLSearchParams({period:"custom",from:day,to:day})); }
  catch { return Response.json({error:"Select a valid order date."},{status:400,headers}); }
  try {
    await ensureSchema();
    const [orders] = await database().query<RowDataPacket[]>(`SELECT id,source,created_at,items_json,total,payment_status,status,note
      FROM orders WHERE created_at >= DATE_SUB(?, INTERVAL 1 DAY) AND created_at < DATE_ADD(?, INTERVAL 2 DAY)
      ORDER BY created_at,id`,[day,day]);
    const time = new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
    const channels: Record<string,string> = {website:"Website",shopify:"Shopify",instagram:"Instagram",whatsapp:"WhatsApp",direct:"Direct Sale"};
    const rows = orders.filter(o=>salesDay(new Date(o.created_at))===day).map(o=>({
      time:time.format(new Date(o.created_at)), id:o.id,source:channels[o.source] ?? "Unknown",
      units:(JSON.parse(o.items_json) as {qty:number}[]).reduce((n,item)=>n+Number(item.qty),0),
      total:Number(o.total), payment:orderPaymentLabel(o.payment_status,o.note ?? ""), status:o.status,
    }));
    if (query.get("mode") === "preview") {
      const body = rows.map(r=>`<tr>${[r.time,r.id,r.source,r.units,r.total.toFixed(2),r.payment,r.status]
        .map((value,i)=>`<td>${i===5?`<strong>${escape(value)}</strong>`:escape(value)}</td>`).join("")}</tr>`).join("");
      return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
        <title>Alpha Queen | Daily orders ${day}</title>
        <style>body{margin:0;background:#f5f2ec;color:#242821;font:16px/1.4 system-ui,sans-serif}main{max-width:1080px;margin:24px auto;padding:16px}h1{margin:0}a{color:#20583f;font-weight:700}header{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}.sheet{overflow-x:auto;background:#fff;border:1px solid #d8d1c7}table{width:100%;border-collapse:collapse;white-space:nowrap}th,td{text-align:left;padding:10px 12px;border-bottom:1px solid #e8e3da}th{background:#302b25;color:#fff}td:nth-child(4),td:nth-child(5){text-align:right;font-variant-numeric:tabular-nums}</style>
        <main><header><div><h1>Alpha Queen · Daily orders</h1><p>${day} · ${rows.length} ${rows.length===1?"order":"orders"} (IST)</p></div>
        <a href="/api/admin/daily-orders?date=${day}&amp;mode=download">Download Daily Orders PDF</a></header>
        <div class="sheet"><table><thead><tr>${["Time (IST)","Order ID","Channel","Units","Total (INR)","Payment","Order status"].map(h=>`<th scope="col">${h}</th>`).join("")}</tr></thead>
        <tbody>${body || '<tr><td colspan="7">No orders received on this date.</td></tr>'}</tbody></table></div></main></html>`,
      {headers:{...headers,"Content-Type":"text/html; charset=utf-8"}});
    }
    return new Response(new Uint8Array(await dailyOrdersPdf(day,rows)),{headers:{...headers,"Content-Type":"application/pdf",
      "Content-Disposition":`attachment; filename="alpha-queen-orders-${day}.pdf"`}});
  } catch {
    return Response.json({error:"Could not prepare the daily orders PDF."},{status:500,headers});
  }
}
