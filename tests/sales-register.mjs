import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { PDFDocument } from "pdf-lib";

const snapshot = JSON.stringify({
  date: "2025-11-28",
  totals: { taxable:41905,cgst:1047,sgst:1048,igst:0,gross:44000 },
});
let authorized = false;
let invalid = false;
Object.assign(globalThis,{
  salesTestAdmin: () => authorized,
  salesTestDb: {
    async query(sql, args) {
      if (sql.includes("CREATE TABLE")) return [];
      if (sql.includes("FROM gst_invoices")) {
        assert.deepEqual(args,["2025-11"]);
        return [[
          {order_id:"AQ-TEST-1",invoice_number:"AQ2526-00000001",source:"website",status:"confirmed",snapshot},
          {order_id:"AQ-TEST-2",invoice_number:"AQ2526-00000002",source:"direct",status:"cancelled",snapshot:invalid ? "{}" : snapshot},
        ]];
      }
      assert.deepEqual(args,["2025-11-01","2025-12-01"]);
      return [[
        {id:"AQ-TEST-3",source:"instagram",created_at:"2025-10-31T19:00:00Z",total:299},
        {id:"AQ-TEST-4",source:"website",created_at:"2025-11-30T19:00:00Z",total:999},
      ]];
    },
  },
});
registerHooks({ resolve(specifier, context, next) {
  if (specifier === "@/db/admin-auth") return { url:"data:text/javascript,export const currentAdmin=globalThis.salesTestAdmin",shortCircuit:true };
  if (specifier === "@/db/mysql") return { url:"data:text/javascript,export const database=()=>globalThis.salesTestDb;export const ensureSchema=async()=>{}",shortCircuit:true };
  if (specifier.startsWith("@/lib/")) return next(new URL("../lib/" + specifier.slice(6) + ".ts",import.meta.url).href,context);
  return next(specifier,context);
}});
const {GET} = await import("../app/api/admin/sales-register/route.ts");
const request = (format,month="2025-11") => new Request(`https://example.test/api/admin/sales-register?month=${month}&format=${format}`);
assert.equal((await GET(request("csv"))).status,401);
authorized = true;
assert.equal((await GET(request("csv","2025-13"))).status,400);
const csv = await GET(request("csv"));
assert.equal(csv.status,200);
assert.match(csv.headers.get("content-disposition"),/2025-11\.csv/);
const csvBody = await csv.text();
assert.match(csvBody,/"Issued invoices","AQ2526-00000001"/);
assert.match(csvBody,/"Cancelled invoices","AQ2526-00000002"/);
assert.match(csvBody,/"Paid orders without GST invoice","","2025-11-01","AQ-TEST-3","Instagram","","","","","299.00"/);
assert.doesNotMatch(csvBody,/AQ-TEST-4/);
const pdf = await GET(request("pdf"));
assert.equal(pdf.status,200);
assert.equal((await PDFDocument.load(await pdf.arrayBuffer())).getPageCount(),3);
assert.match((await GET(request("preview"))).headers.get("content-disposition"),/^inline;/);
invalid = true;
assert.equal((await GET(request("csv"))).status,500);
console.log("Sales register: admin gate, month validation, IST boundary, cancellation, PDF / CSV and invalid-snapshot rejection passed.");
