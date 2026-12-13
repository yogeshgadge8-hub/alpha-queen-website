import { currentAdmin, createOrderWorker } from "@/db/admin-auth";
import { database } from "@/db/mysql";
import { relativeRedirect } from "../relative-redirect";

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") !== "same-origin" || !await currentAdmin()) return new Response("Owner required",{status:403});
  const data = await request.formData();
  try {
    if (data.get("action") === "disable") {
      const id = String(data.get("workerId"));
      if (!/^\d+$/.test(id)) return new Response("Invalid worker",{status:400});
      await database().execute("UPDATE order_workers SET disabled=TRUE WHERE admin_id=?",[id]);
      await database().execute("DELETE FROM admin_sessions WHERE admin_id=? AND EXISTS(SELECT 1 FROM order_workers WHERE admin_id=?)",[id,id]);
    } else if (data.get("action") === "create") {
      await createOrderWorker(String(data.get("username") ?? "").trim().toLowerCase(),String(data.get("password") ?? ""));
    } else return new Response("Invalid action",{status:400});
    return relativeRedirect("/admin/order-workers",{saved:"1"});
  } catch { return relativeRedirect("/admin/order-workers",{error:"1"}); }
}
