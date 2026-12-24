import type { RowDataPacket } from "mysql2/promise";
import { currentAdmin } from "@/db/admin-auth";
import { database, ensureSchema } from "@/db/mysql";
import { registerCsv, registerPdf, sections, type RegisterRow } from "@/lib/sales-register";
import { salesDay } from "@/lib/sales-report";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const channel = (source: string) => ({ website:"Website", shopify:"Shopify", whatsapp:"WhatsApp", instagram:"Instagram", direct:"Direct Sale" })[source] ?? "Unknown";

export async function GET(request: Request) {
  if (!await currentAdmin()) return Response.json({error:"Admin login required"}, {status:401,headers});
  const query = new URL(request.url).searchParams;
  const month = query.get("month") ?? "";
  const requestedFormat = query.get("format");
  const inline = requestedFormat === "preview";
  const format = inline ? "pdf" : requestedFormat;
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) || month > salesDay().slice(0,7) || (format !== "csv" && format !== "pdf")) {
    return Response.json({error:"Choose a valid month and PDF or CSV."},{status:400,headers});
  }
  try {
    await ensureSchema();
    const db = database();
    await db.query(`CREATE TABLE IF NOT EXISTS gst_invoices (
      order_id VARCHAR(40) PRIMARY KEY, invoice_number VARCHAR(16) NOT NULL UNIQUE, snapshot LONGTEXT NOT NULL
    ) ENGINE=InnoDB`);
    const start = month + "-01";
    const next = new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),1)).toISOString().slice(0,10);
    const [invoices] = await db.query<RowDataPacket[]>(`SELECT i.*, o.source, o.status FROM gst_invoices i
      LEFT JOIN orders o ON o.id=i.order_id
      WHERE LEFT(JSON_UNQUOTE(JSON_EXTRACT(i.snapshot,'$.date')),7)=?
      ORDER BY invoice_number`, [month]);
    const rows: RegisterRow[] = invoices.map(i => {
      const {date,totals:t} = JSON.parse(i.snapshot);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !t ||
        ![t.taxable,t.cgst,t.sgst,t.igst,t.gross].every(n => Number.isSafeInteger(n) && n >= 0) ||
        t.taxable+t.cgst+t.sgst+t.igst !== t.gross) throw new Error("Invalid stored invoice");
      return {section:i.status === "cancelled" ? sections[1] : sections[0],number:i.invoice_number,
        date,order:i.order_id,source:channel(i.source),taxable:t.taxable,cgst:t.cgst,sgst:t.sgst,igst:t.igst,gross:t.gross};
    });
    const [uninvoiced] = await db.query<RowDataPacket[]>(`SELECT o.id,o.created_at,o.source,o.total FROM orders o
      LEFT JOIN gst_invoices i ON i.order_id=o.id
      WHERE i.order_id IS NULL AND o.payment_status='paid' AND o.status<>'cancelled'
      AND o.created_at >= DATE_SUB(?, INTERVAL 1 DAY) AND o.created_at < DATE_ADD(?, INTERVAL 1 DAY)`, [start,next]);
    for (const o of uninvoiced) {
      const date = salesDay(new Date(o.created_at));
      if (date.slice(0,7) === month) rows.push({section:sections[2],number:"",date,order:o.id,source:channel(o.source),gross:Math.round(Number(o.total)*100)});
    }
    rows.sort((a,b) => sections.indexOf(a.section)-sections.indexOf(b.section) || a.date.localeCompare(b.date) || a.number.localeCompare(b.number) || a.order.localeCompare(b.order));
    const data = format === "pdf" ? new Uint8Array(await registerPdf(month,rows)) : registerCsv(rows);
    return new Response(data, {headers:{...headers, "Content-Type":format === "pdf" ? "application/pdf" : "text/csv; charset=utf-8",
      "Content-Disposition":`${inline ? "inline" : "attachment"}; filename="alpha-queen-sales-register-${month}.${format}"`,
      "X-Content-Type-Options":"nosniff"}});
  } catch (error) {
    console.error("Sales register export failed", error instanceof Error ? error.name : "Unknown error");
    return Response.json({error:"Could not generate the register. No partial report was exported."},{status:500,headers});
  }
}
