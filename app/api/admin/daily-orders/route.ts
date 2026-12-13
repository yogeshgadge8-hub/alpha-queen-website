import type { RowDataPacket } from "mysql2/promise";
import { currentAdmin } from "@/db/admin-auth";
import { database, ensureSchema } from "@/db/mysql";
import { dailyOrdersPdf, orderPaymentLabel } from "@/lib/daily-orders-pdf";
import { reportRange, salesDay } from "@/lib/sales-report";

export const dynamic = "force-dynamic";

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
    const channels: Record<string,string> = {website:"Website",instagram:"Instagram",whatsapp:"WhatsApp",direct:"Direct Sale"};
    const rows = orders.filter(o=>salesDay(new Date(o.created_at))===day).map(o=>({
      time:time.format(new Date(o.created_at)), id:o.id,source:channels[o.source] ?? "Unknown",
      units:(JSON.parse(o.items_json) as {qty:number}[]).reduce((n,item)=>n+Number(item.qty),0),
      total:Number(o.total), payment:orderPaymentLabel(o.payment_status,o.note ?? ""), status:o.status,
    }));
    return new Response(new Uint8Array(await dailyOrdersPdf(day,rows)),{headers:{...headers,"Content-Type":"application/pdf",
      "Content-Disposition":`${query.get("mode")==="preview"?"inline":"attachment"}; filename="alpha-queen-orders-${day}.pdf"`}});
  } catch {
    return Response.json({error:"Could not prepare the daily orders PDF."},{status:500,headers});
  }
}
